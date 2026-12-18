import "server-only";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, otpsCliente, sorteoParticipantes } from "@/db/schema";
import { enviarCorreo } from "@/lib/buzon/enviar";
import { emitirCuponDescuentoPrimeraVez } from "@/lib/dataAccess";
import { insertAuditoria } from "@/lib/dataAccess/auditoria";
import { clienteFromRow } from "@/lib/dataAccess/clientes";
import { fichaConDueno } from "@/lib/instagram/cuponSeguidor";
import { envolverCorreoBase, envolverHtmlBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { rateLimited } from "@/lib/rateLimit";
import {
  PATENTE_FORMATO_MSG,
  TELEFONO_FORMATO_MSG,
  esCorreoDeRelleno,
  esEmailEnviable,
  fmtCaducidad,
  fmtCLP,
  formatTelefono,
  isValidPatente,
  isValidTelefono,
  normPlate,
  uid,
} from "@/lib/helpers";
import {
  SORTEO_CUPON_DIAS,
  SORTEO_CUPON_LOTE,
  SORTEO_CUPON_VALOR,
  SORTEO_FECHA_TEXTO,
  SORTEO_ID,
  SORTEO_PREMIO,
  sorteoAbierto,
} from "./config";

// Inscripción al sorteo desde zplash.cl/sorteo (dic-2026, campaña de Meta).
// Pide nombre, correo, celular y patente, y siempre confirma un correo con un
// código de 6 dígitos antes de inscribir. Mismo modelo de seguridad que el
// descuento de Instagram (@/lib/instagram/cuponSeguidor):
//
// Mi Cuenta abre todas las fichas que tienen el mismo correo, así que escribir
// un correo en una ficha es entregársela a quien lo controle, con su plan, su
// tarjeta y su historial. Por eso el código va al correo que hace falta para
// probar que la ficha es de quien la está actualizando (ver planificar):
//
//  - Patente sin ficha → se crea con los datos escritos ("nueva"). El código
//    va al correo escrito.
//  - Ficha con un correo bueno → el código va a ESE correo, siempre. Quien lo
//    recibe es el dueño: se le actualizan nombre y celular ("dueno"). El
//    correo no se cambia desde acá (se cambia en Mi Cuenta, que lo verifica).
//    No hay "no tengo acceso a ese correo": si no, cualquiera que sepa la
//    patente la inscribe con su correo y deja al dueño fuera del sorteo.
//  - Ficha sin correo bueno y sin dueño (sin plan, compras ni tarjeta) → se
//    le escriben los tres datos ("actualizar"); el código va al correo escrito.
//  - Ficha sin correo bueno pero con dueño → no hay cómo probar que es suyo:
//    participa y la ficha no se toca ("sin_cambios").
//
// "nueva" y "actualizar" no dan nada que Mi Cuenta no dé ya: ahí cualquiera
// con un correo verificado agrega una patente nueva o reclama una ficha
// huérfana con el mismo criterio (ver vincularPatenteACuenta).
//
// El descuento de primera vez va a la patente que nunca ha venido: sin ficha,
// o con ficha sin visitas y sin dueño (un alta por WhatsApp que nunca lavó).
//
// Una participación por patente y otra por correo confirmado en cada sorteo:
// eso impide inscribir muchas patentes inventadas para tener más números.

const USUARIO = "Sorteo";
const DURACION_CODIGO_MS = 10 * 60 * 1000;
const LIMITE_INTENTOS_CODIGO = 5;

type Modo = "nueva" | "actualizar" | "dueno" | "sin_cambios";

export interface EntradaSorteo {
  nombre: string;
  email: string;
  telefono: string;
  patente: string;
  solicitudId?: string;
  codigoVerificacion?: string;
}

export type ResultadoSorteo =
  | {
      estado: "listo";
      participanteId: string;
      numero: number;
      ficha: Modo;
      email: string;
      cupon: { codigo: string; valor: number; fechaCaducidad: string } | null;
    }
  | { estado: "codigo"; solicitudId: string; email: string; alCorreoRegistrado: boolean }
  | { estado: "error"; error: string };

function enmascararEmail(email: string): string {
  const [usuario, dominio] = email.split("@");
  return `${usuario.slice(0, 1)}${"*".repeat(Math.max(usuario.length - 1, 1))}@${dominio}`;
}

function correoUsable(email: string | null | undefined): email is string {
  return !!email?.trim() && esEmailEnviable(email) && !esCorreoDeRelleno(email);
}

/** Solo letras: va al saludo de correos y a la ficha. */
function limpiarNombre(nombre: string): string {
  return nombre
    .replace(/[^\p{L}\p{M}' -]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

type Db = Pick<ReturnType<typeof getDb>, "select">;

/** Qué se va a hacer con la ficha y a qué correo va el código. Se recalcula en
 * cada paso (y otra vez bajo el candado): nunca se confía en la página. */
async function planificar(db: Db, patente: string, emailEscrito: string) {
  const [row] = await db.select().from(clientes).where(eq(clientes.patente, patente)).limit(1);
  const ficha = row ? clienteFromRow(row) : null;
  if (!ficha) return { ficha, modo: "nueva" as Modo, destino: emailEscrito };
  if (correoUsable(ficha.email)) {
    return { ficha, modo: "dueno" as Modo, destino: ficha.email.trim().toLowerCase() };
  }
  const modo: Modo = (await fichaConDueno(db, ficha)) ? "sin_cambios" : "actualizar";
  return { ficha, modo, destino: emailEscrito };
}

async function yaParticipa(db: Db, patente: string, email: string): Promise<string | null> {
  const [porPatente] = await db
    .select({ id: sorteoParticipantes.id })
    .from(sorteoParticipantes)
    .where(and(eq(sorteoParticipantes.sorteo, SORTEO_ID), eq(sorteoParticipantes.patente, patente)))
    .limit(1);
  if (porPatente) return "Esta patente ya está participando en el sorteo. ¡Mucha suerte!";
  const [porEmail] = await db
    .select({ id: sorteoParticipantes.id })
    .from(sorteoParticipantes)
    .where(and(eq(sorteoParticipantes.sorteo, SORTEO_ID), sql`lower(${sorteoParticipantes.email}) = ${email}`))
    .limit(1);
  if (porEmail) return "Este correo ya está participando con otra patente. Es una participación por persona.";
  return null;
}

async function enviarCodigo(email: string, codigo: string) {
  return enviarCorreo({
    para: [email],
    asunto: `${codigo} es tu código para participar en el sorteo de ZPlash`,
    html: envolverHtmlBase(
      `
      <p style="margin:0 0 20px;">Tu código para participar en el sorteo de <strong>${SORTEO_PREMIO}</strong> es:</p>
      <p style="margin:0 0 20px; font-size:32px; font-weight:bold; letter-spacing:8px; color:#262320;">${codigo}</p>
      <p style="margin:0;">Vence en 10 minutos. Si no lo pediste, ignora este correo.</p>
      `,
      { boton: false }
    ),
  });
}

/** Un paso de la inscripción. Sin solicitudId manda el código; con él, lo
 * verifica e inscribe. */
export async function inscribirEnSorteo(entrada: EntradaSorteo): Promise<ResultadoSorteo> {
  if (!sorteoAbierto()) return { estado: "error", error: "Las inscripciones para este sorteo ya cerraron." };

  const nombre = limpiarNombre(entrada.nombre || "");
  const email = (entrada.email || "").trim().toLowerCase();
  const telefono = formatTelefono(entrada.telefono);
  const patente = normPlate(entrada.patente || "");
  if (nombre.length < 2) return { estado: "error", error: "Escribe tu nombre." };
  if (!correoUsable(email)) return { estado: "error", error: "Revisa tu correo: tiene que ser uno donde recibas mensajes." };
  if (!isValidTelefono(telefono)) return { estado: "error", error: TELEFONO_FORMATO_MSG };
  if (!isValidPatente(patente)) return { estado: "error", error: PATENTE_FORMATO_MSG };

  const db = getDb();
  const plan = await planificar(db, patente, email);
  if (plan.ficha?.nonGrato) return { estado: "error", error: "Esta patente no puede participar. Comunícate con el local." };
  // "Uno por persona" se mide con el correo que queda guardado (destino).
  const repetido = await yaParticipa(db, patente, plan.destino);
  if (repetido) return { estado: "error", error: repetido };

  if (!entrada.solicitudId) {
    if (await rateLimited(`sorteo-otp:${plan.destino}`, 4, 10 * 60 * 1000)) {
      return { estado: "error", error: "Pediste muchos códigos para este correo, espera unos minutos." };
    }
    const codigo = String(crypto.randomInt(100000, 1000000));
    const solicitudId = uid();
    await db.insert(otpsCliente).values({
      id: solicitudId,
      email: plan.destino,
      codigoHash: await bcrypt.hash(codigo, 10),
      expiraEn: new Date(Date.now() + DURACION_CODIGO_MS).toISOString(),
    });
    const envio = await enviarCodigo(plan.destino, codigo);
    if (!envio.ok) return { estado: "error", error: "No pudimos enviarte el código por correo, intenta de nuevo." };
    const alCorreoRegistrado = plan.destino !== email;
    // El correo de la ficha no se muestra, ni enmascarado: con solo saber una
    // patente se sabría si es cliente y parte de su correo.
    return { estado: "codigo", solicitudId, email: alCorreoRegistrado ? "" : enmascararEmail(plan.destino), alCorreoRegistrado };
  }

  // El intento se cuenta antes de comparar y en un solo UPDATE: con requests
  // en paralelo no se pasa del límite (mismo patrón que datos-contacto).
  const [otp] = await db
    .update(otpsCliente)
    .set({ intentos: sql`${otpsCliente.intentos} + 1` })
    .where(
      and(
        eq(otpsCliente.id, entrada.solicitudId),
        isNull(otpsCliente.usadoEn),
        sql`${otpsCliente.intentos} < ${LIMITE_INTENTOS_CODIGO}`,
        sql`${otpsCliente.expiraEn} > now()`
      )
    )
    .returning();
  // El código tiene que haber ido al correo que este plan exige.
  if (!otp || otp.email !== plan.destino) return { estado: "error", error: "El código venció. Pide uno nuevo." };
  if (!/^\d{6}$/.test(entrada.codigoVerificacion || "") || !(await bcrypt.compare(entrada.codigoVerificacion!, otp.codigoHash))) {
    return { estado: "error", error: "Código incorrecto." };
  }
  const [consumido] = await db
    .update(otpsCliente)
    .set({ usadoEn: new Date().toISOString() })
    .where(and(eq(otpsCliente.id, otp.id), isNull(otpsCliente.usadoEn)))
    .returning({ id: otpsCliente.id });
  if (!consumido) return { estado: "error", error: "El código venció. Pide uno nuevo." };

  // Si la inscripción no termina, el código vuelve a servir para reintentar.
  const liberar = () => db.update(otpsCliente).set({ usadoEn: null }).where(eq(otpsCliente.id, otp.id));
  try {
    const r = await inscribir({ nombre, email, telefono, patente, verificado: plan.destino });
    if (r.estado !== "listo") await liberar();
    return r;
  } catch (error) {
    await liberar();
    throw error;
  }
}

async function inscribir(d: {
  nombre: string;
  email: string;
  telefono: string;
  patente: string;
  verificado: string;
}): Promise<ResultadoSorteo> {
  const ahora = new Date().toISOString();
  const participanteId = uid();

  const r = await getDb().transaction(async (tx) => {
    // Un candado por sorteo (numera en orden) y otro por patente (la ficha).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"sorteo:" + SORTEO_ID}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${d.patente}))`);

    const repetido = await yaParticipa(tx, d.patente, d.verificado);
    if (repetido) return { resultado: { estado: "error", error: repetido } as ResultadoSorteo };
    // Releído bajo el candado: alguien pudo crear la ficha o cambiarle el
    // correo entre el envío del código y ahora.
    const plan = await planificar(tx, d.patente, d.email);
    if (plan.destino !== d.verificado) {
      return { resultado: { estado: "error", error: "Los datos de esta patente cambiaron. Vuelve a empezar." } as ResultadoSorteo };
    }

    let clienteId: string | null = plan.ficha?.id ?? null;
    let auditoria: Parameters<typeof insertAuditoria>[0] = [];
    // Nunca ha venido: sin ficha, o ficha sin visitas y sin dueño (plan,
    // compras ni tarjeta). Se decide antes de tocar la ficha.
    const primeraVez =
      !plan.ficha || (plan.modo !== "sin_cambios" && (plan.ficha.visitas || 0) === 0 && !(await fichaConDueno(tx, plan.ficha)));
    if (plan.modo === "nueva") {
      clienteId = uid();
      const nueva = {
        id: clienteId,
        nombre: d.nombre,
        patente: d.patente,
        telefono: d.telefono,
        email: d.email,
        plan: "",
        vencimiento: null,
        origen: "WEB",
        visitas: 0,
        creadoEn: ahora,
        creadoPor: USUARIO,
      };
      await tx.insert(clientes).values(nueva);
      auditoria = [{ tabla: "clientes", registroId: clienteId, accion: "insert", datosAnteriores: null, datosNuevos: nueva, usuario: USUARIO }];
    } else if (plan.ficha && (plan.modo === "dueno" || plan.modo === "actualizar")) {
      const ficha = plan.ficha;
      const cambios: { nombre?: string; telefono?: string; email?: string } = {};
      if (ficha.nombre !== d.nombre) cambios.nombre = d.nombre;
      if (ficha.telefono !== d.telefono) cambios.telefono = d.telefono;
      if (plan.modo === "actualizar" && ficha.email !== d.email) cambios.email = d.email;
      if (Object.keys(cambios).length) {
        await tx.update(clientes).set(cambios).where(eq(clientes.id, ficha.id));
        const antes = Object.fromEntries(Object.keys(cambios).map((k) => [k, ficha[k as keyof typeof cambios] || null]));
        auditoria = [{ tabla: "clientes", registroId: ficha.id, accion: "update", datosAnteriores: antes, datosNuevos: cambios, usuario: USUARIO }];
      }
    }

    const [{ siguiente }] = await tx
      .select({ siguiente: sql<number>`coalesce(max(${sorteoParticipantes.numero}), 0) + 1` })
      .from(sorteoParticipantes)
      .where(eq(sorteoParticipantes.sorteo, SORTEO_ID));
    const numero = Number(siguiente);
    await tx.insert(sorteoParticipantes).values({
      id: participanteId,
      sorteo: SORTEO_ID,
      numero,
      patente: d.patente,
      clienteId,
      nombre: d.nombre,
      // Siempre el correo confirmado: es por donde se le avisa si gana.
      email: d.verificado,
      telefono: d.telefono,
      ficha: plan.modo,
      creadoEn: ahora,
    });
    return { resultado: null, numero, modo: plan.modo, primeraVez, auditoria };
  });
  if (r.resultado) return r.resultado;
  if (r.auditoria?.length) await insertAuditoria(r.auditoria);

  // Descuento de primera vez (ver primeraVez). Fuera de la transacción: si
  // falla, la persona igual queda participando. Si la patente ya tenía un
  // descuento sin usar (p. ej. el pop-up de la portada),
  // emitirCuponDescuentoPrimeraVez devuelve ese y no crea otro.
  let cupon: { codigo: string; valor: number; fechaCaducidad: string } | null = null;
  if (r.primeraVez) {
    try {
      const c = await emitirCuponDescuentoPrimeraVez({
        patente: d.patente,
        valor: SORTEO_CUPON_VALOR,
        diasValidez: SORTEO_CUPON_DIAS,
        nombreLote: SORTEO_CUPON_LOTE,
        creadoPor: USUARIO,
      });
      cupon = { codigo: c.codigo, valor: c.valor, fechaCaducidad: c.fechaCaducidad };
      await getDb().update(sorteoParticipantes).set({ cuponCodigo: c.codigo }).where(eq(sorteoParticipantes.id, participanteId));
    } catch (error) {
      console.error("Sorteo: no se pudo emitir el descuento de primera vez", d.patente, error);
    }
  }

  await enviarConfirmacion(d.verificado, d.nombre, d.patente, r.numero, cupon).catch((error) =>
    console.error("Sorteo: no se pudo enviar la confirmación", error)
  );

  return { estado: "listo", participanteId, numero: r.numero, ficha: r.modo, email: enmascararEmail(d.verificado), cupon };
}

async function enviarConfirmacion(
  email: string,
  nombre: string,
  patente: string,
  numero: number,
  cupon: { codigo: string; valor: number; fechaCaducidad: string } | null
) {
  const primerNombre = nombre.split(" ")[0];
  const textoCupon = cupon
    ? "\n\nAdemás, tu descuento de **{{monto}}** para tu primer Lavado Full Túnel ya quedó guardado en la patente {{patente}}: solo llega y pasa, lo aplicamos automáticamente.\n\n" +
      "Código de respaldo: **{{codigo}}**, válido hasta el {{fecha}} (incluido)."
    : "";
  await enviarCorreoTransaccional({
    to: email,
    subject: `Estás participando en el sorteo de ${SORTEO_PREMIO} (N° ${numero})`,
    html: envolverCorreoBase(
      "¡Hola {{nombre}}! Ya estás participando en el sorteo de **{{premio}}** de ZPlash.\n\n" +
        "Patente: **{{patente}}**\nTu número de participación: **{{numero}}**\n\n" +
        "Sorteamos el {{fecha_sorteo}} y avisamos a los ganadores por correo y teléfono." +
        textoCupon +
        "\n\nBases del sorteo: https://zplash.cl/sorteo/bases",
      {
        nombre: primerNombre,
        premio: SORTEO_PREMIO,
        patente,
        numero: String(numero),
        fecha_sorteo: SORTEO_FECHA_TEXTO,
        monto: cupon ? fmtCLP(cupon.valor) : "",
        codigo: cupon?.codigo ?? "",
        fecha: cupon ? fmtCaducidad(cupon.fechaCaducidad) : "",
      }
    ),
  });
}

/** Para el evento Lead de Meta (/api/meta/evento): la inscripción existe y es reciente. */
export async function participanteReciente(id: string): Promise<boolean> {
  const [fila] = await getDb()
    .select({ id: sorteoParticipantes.id })
    .from(sorteoParticipantes)
    .where(and(eq(sorteoParticipantes.id, id), sql`${sorteoParticipantes.creadoEn} > now() - interval '24 hours'`))
    .limit(1);
  return !!fila;
}
