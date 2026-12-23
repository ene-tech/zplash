import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, sorteoParticipantes } from "@/db/schema";
import { emitirCuponDescuentoPrimeraVez } from "@/lib/dataAccess";
import { insertAuditoria } from "@/lib/dataAccess/auditoria";
import { clienteFromRow } from "@/lib/dataAccess/clientes";
import { fichaConDueno } from "@/lib/instagram/cuponSeguidor";
import { envolverCorreoBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { rateLimited } from "@/lib/rateLimit";
import { enviarSms } from "@/lib/sms/enviar";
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
  telefonoE164,
  uid,
} from "@/lib/helpers";
import type { Cliente } from "@/types";
import { datosFaltantesSorteo, limpiarNombre, type DatoSorteo } from "./datosCompletos";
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
// Pide nombre, correo, celular y patente. Desde el 23-dic-2026 (decisión del
// usuario) el correo y el celular se confirman cada uno con un código de 6
// dígitos antes de inscribir (ver ./codigos y /api/sorteo); entre el 18 y el
// 23-dic bastaba con llenar el formulario.
//
// Los códigos prueban que el correo y el celular escritos son de quien
// escribe, no que la patente sea suya, así que el sorteo sigue sin tocar NUNCA
// una ficha que ya existe: Mi Cuenta abre todas las fichas con el mismo
// correo, y escribir un correo en una ficha sería entregársela a cualquiera.
//
//  - Patente y correo que no son de ningún cliente → se crea la ficha con los
//    datos escritos y participa ("nueva").
//  - La patente, o si no el correo, ya es de un cliente → solo sigue si el
//    correo o el celular escritos son los de la ficha; si no, se le pide
//    inscribirse con los datos registrados. Si coinciden, se le dice que ya es
//    cliente. Si su ficha tiene nombre, correo y celular buenos, participa con
//    ESOS datos (no los escritos) y se le confirma a su correo ("cliente").
//    Si le falta alguno, se le avisa por el medio que tenga bueno (correo, si
//    no SMS) que complete sus datos en Mi Cuenta: todo cliente con los datos
//    completos participa automáticamente (scripts/sorteo.mts lo suma al
//    bolillero al sortear, ver ./datosCompletos).
//
// El descuento de primera vez va a la patente que nunca ha venido: sin ficha,
// o con ficha sin visitas y sin dueño (un alta por WhatsApp que nunca lavó).
//
// Una participación por patente y otra por correo en cada sorteo.

const USUARIO = "Sorteo";
const MI_CUENTA = "https://zplash.cl/cliente";

type Modo = "nueva" | "cliente";
type Dato = DatoSorteo;

export interface EntradaSorteo {
  nombre: string;
  email: string;
  telefono: string;
  patente: string;
}

/** Última marca de campaña de la visita (ver /api/sorteo): se guarda con la
 * inscripción para separar después las ventas por origen. */
export interface OrigenSorteo {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  fbclid: string | null;
}

type Cupon = { codigo: string; valor: number; fechaCaducidad: string };

export type ResultadoSorteo =
  | { estado: "listo"; participanteId: string; numero: number; email: string; cupon: Cupon | null }
  // La patente o el correo ya son de un cliente. participanteId solo si se
  // inscribió ahora (para el evento Lead de Meta).
  | { estado: "cliente"; participando: true; participanteId: string | null }
  | { estado: "cliente"; participando: false; faltan: Dato[]; aviso: "correo" | "sms" | null }
  | { estado: "error"; error: string };

function enmascararEmail(email: string): string {
  const [usuario, dominio] = email.split("@");
  return `${usuario.slice(0, 1)}${"*".repeat(Math.max(usuario.length - 1, 1))}@${dominio}`;
}

function correoUsable(email: string | null | undefined): email is string {
  return !!email?.trim() && esEmailEnviable(email) && !esCorreoDeRelleno(email);
}


type Db = Pick<ReturnType<typeof getDb>, "select">;

/** La ficha de la patente o, si no hay, la del correo (la con más visitas). */
async function buscarFicha(db: Db, patente: string, email: string): Promise<Cliente | null> {
  const [porPatente] = await db.select().from(clientes).where(eq(clientes.patente, patente)).limit(1);
  if (porPatente) return clienteFromRow(porPatente);
  const [porEmail] = await db
    .select()
    .from(clientes)
    .where(sql`lower(trim(${clientes.email})) = ${email}`)
    .orderBy(desc(clientes.visitas))
    .limit(1);
  return porEmail ? clienteFromRow(porEmail) : null;
}

function coincideConFicha(ficha: Cliente, email: string, telefono: string): boolean {
  if ((ficha.email || "").trim().toLowerCase() === email) return true;
  const celular = telefonoE164(ficha.telefono);
  return !!celular && celular === telefonoE164(telefono);
}


async function yaParticipa(db: Db, patente: string, email: string): Promise<"patente" | "correo" | null> {
  const [porPatente] = await db
    .select({ id: sorteoParticipantes.id })
    .from(sorteoParticipantes)
    .where(and(eq(sorteoParticipantes.sorteo, SORTEO_ID), eq(sorteoParticipantes.patente, patente)))
    .limit(1);
  if (porPatente) return "patente";
  const [porEmail] = await db
    .select({ id: sorteoParticipantes.id })
    .from(sorteoParticipantes)
    .where(and(eq(sorteoParticipantes.sorteo, SORTEO_ID), sql`lower(${sorteoParticipantes.email}) = ${email}`))
    .limit(1);
  return porEmail ? "correo" : null;
}

function listaDatos(faltan: Dato[]): string {
  return faltan.length === 1 ? `tu ${faltan[0]}` : `tu ${faltan.slice(0, -1).join(", tu ")} y tu ${faltan[faltan.length - 1]}`;
}

/** Aviso a la ficha incompleta para que complete sus datos en Mi Cuenta. Uno
 * por ficha al día: cualquiera puede escribir una patente en el formulario. */
async function avisarDatosFaltantes(ficha: Cliente, faltan: Dato[]): Promise<"correo" | "sms" | null> {
  const porCorreo = !faltan.includes("correo");
  const celular = telefonoE164(ficha.telefono);
  if (!porCorreo && !celular) return null;
  if (await rateLimited(`sorteo-aviso:${ficha.id}`, 1, 24 * 60 * 60 * 1000)) return porCorreo ? "correo" : "sms";
  // Tope diario de SMS: el formulario es público y cada SMS cuesta.
  if (!porCorreo && (await rateLimited("sorteo-aviso-sms", 100, 24 * 60 * 60 * 1000))) return null;

  const primerNombre = limpiarNombre(ficha.nombre || "").split(" ")[0];
  if (porCorreo) {
    await enviarCorreoTransaccional({
      to: (ficha.email || "").trim(),
      subject: `Completa tus datos para participar en el sorteo de ${SORTEO_PREMIO}`,
      html: envolverCorreoBase(
        "¡Hola{{nombre}}! Quisiste participar en el sorteo de **{{premio}}** de ZPlash con la patente **{{patente}}**, que ya está registrada como cliente.\n\n" +
          "Para participar te falta completar {{faltan}} {{donde}}\n\n" +
          "Apenas lo completes quedas participando automáticamente, no tienes que hacer nada más. Sorteamos el {{fecha_sorteo}}.",
        {
          nombre: primerNombre ? ` ${primerNombre}` : "",
          premio: SORTEO_PREMIO,
          patente: ficha.patente,
          faltan: listaDatos(faltan),
          donde: `en Mi Cuenta: ${MI_CUENTA}`,
          fecha_sorteo: SORTEO_FECHA_TEXTO,
        }
      ),
    }).catch((error) => console.error("Sorteo: no se pudo enviar el aviso de datos faltantes", ficha.patente, error));
    return "correo";
  }
  // Sin correo no se entra a Mi Cuenta con esta ficha: se agrega la patente
  // con un correo nuevo (Mi Cuenta lo verifica) o se completa en el local.
  const envio = await enviarSms({
    telefono: celular!,
    texto: `ZPlash: para participar en el sorteo de ${SORTEO_PREMIO} con la patente ${ficha.patente} completa ${listaDatos(faltan)} ${faltan.includes("nombre") ? "en el local" : `en ${MI_CUENTA} o en el local`} y quedas participando`,
    campana: "sorteo-datos-faltantes",
    clienteId: ficha.id,
    enviadoPor: USUARIO,
  });
  if (!envio.ok) console.error("Sorteo: no se pudo enviar el SMS de datos faltantes", ficha.patente, envio.error);
  return "sms";
}

/** Los datos del formulario normalizados y revisados, o el error para mostrar. */
export function normalizarEntradaSorteo(entrada: EntradaSorteo): EntradaSorteo | { error: string } {
  if (!sorteoAbierto()) return { error: "Las inscripciones para este sorteo ya cerraron." };
  const nombre = limpiarNombre(entrada.nombre || "");
  const email = (entrada.email || "").trim().toLowerCase();
  const telefono = formatTelefono(entrada.telefono);
  const patente = normPlate(entrada.patente || "");
  if (nombre.length < 2) return { error: "Escribe tu nombre." };
  if (!correoUsable(email)) return { error: "Revisa tu correo: tiene que ser uno donde recibas mensajes." };
  if (!telefonoE164(telefono) || !isValidTelefono(telefono)) return { error: TELEFONO_FORMATO_MSG };
  if (!isValidPatente(patente)) return { error: PATENTE_FORMATO_MSG };
  return { nombre, email, telefono, patente };
}

const OTROS_DATOS_DE_CONTACTO =
  "Esta patente ya está registrada en ZPlash con otros datos de contacto. Para participar, inscríbela con el correo o el celular que tiene registrados, o actualízalos en el local.";

/** Antes de mandar los códigos (ver ./codigos): la respuesta para quien no
 * necesita códigos porque igual va a rebotar o ya está participando, sin
 * gastar un SMS. Las mismas decisiones que inscribirEnSorteo, sin escribir
 * nada. Recibe la entrada ya normalizada. Null = hay que mandar los códigos. */
export async function respuestaSinCodigos(d: EntradaSorteo): Promise<ResultadoSorteo | null> {
  const db = getDb();
  const ficha = await buscarFicha(db, d.patente, d.email);
  if (ficha?.nonGrato) return { estado: "error", error: "Esta patente no puede participar. Comunícate con el local." };
  if (!ficha) {
    const repetido = await yaParticipa(db, d.patente, d.email);
    if (repetido === "patente") return { estado: "error", error: "Esta patente ya está participando en el sorteo. ¡Mucha suerte!" };
    if (repetido === "correo") return { estado: "error", error: "Este correo ya está participando con otra patente. Es una participación por persona." };
    return null;
  }
  const faltan = datosFaltantesSorteo(ficha);
  if (!coincideConFicha(ficha, d.email, d.telefono)) {
    if (!faltan.length) return { estado: "cliente", participando: true, participanteId: null };
    return { estado: "error", error: OTROS_DATOS_DE_CONTACTO };
  }
  if (await yaParticipa(db, ficha.patente, "")) return { estado: "cliente", participando: true, participanteId: null };
  return null;
}

/** Inscribe con el correo y el celular ya confirmados con sus códigos (ver
 * /api/sorteo). Recibe la entrada sin normalizar. */
export async function inscribirEnSorteo(entrada: EntradaSorteo, origen: OrigenSorteo | null = null): Promise<ResultadoSorteo> {
  const normalizada = normalizarEntradaSorteo(entrada);
  if ("error" in normalizada) return { estado: "error", error: normalizada.error };
  const { nombre, email, telefono, patente } = normalizada;

  const ficha = await buscarFicha(getDb(), patente, email);
  if (ficha?.nonGrato) return { estado: "error", error: "Esta patente no puede participar. Comunícate con el local." };

  if (!ficha) {
    const repetido = await yaParticipa(getDb(), patente, email);
    if (repetido === "patente") return { estado: "error", error: "Esta patente ya está participando en el sorteo. ¡Mucha suerte!" };
    if (repetido === "correo") return { estado: "error", error: "Este correo ya está participando con otra patente. Es una participación por persona." };
    return inscribir({ nombre, email, telefono, patente }, null, origen);
  }

  // Solo quien escribe el correo o el celular de la ficha la inscribe (y
  // recibe el aviso de datos faltantes): si no, cualquiera que sepa una
  // patente inscribe al dueño sin que lo sepa o le manda mensajes.
  const faltan = datosFaltantesSorteo(ficha);
  if (!coincideConFicha(ficha, email, telefono)) {
    // Con los datos completos ya participa sola (ver ./datosCompletos): se le
    // dice, sin inscribirla desde acá ni mostrar sus datos.
    if (!faltan.length) return { estado: "cliente", participando: true, participanteId: null };
    return { estado: "error", error: OTROS_DATOS_DE_CONTACTO };
  }

  if (faltan.length) {
    // Ya pudo haber participado antes con los datos completos.
    if (await yaParticipa(getDb(), ficha.patente, "")) return { estado: "cliente", participando: true, participanteId: null };
    return { estado: "cliente", participando: false, faltan, aviso: await avisarDatosFaltantes(ficha, faltan) };
  }
  const r = await inscribir(
    { nombre: limpiarNombre(ficha.nombre), email: (ficha.email || "").trim().toLowerCase(), telefono: formatTelefono(ficha.telefono), patente: ficha.patente },
    ficha,
    origen
  );
  if (r.estado === "listo") return { estado: "cliente", participando: true, participanteId: r.participanteId };
  return r;
}

async function inscribir(d: EntradaSorteo, ficha: Cliente | null, origen: OrigenSorteo | null): Promise<ResultadoSorteo> {
  const ahora = new Date().toISOString();
  const participanteId = uid();
  const modo: Modo = ficha ? "cliente" : "nueva";

  const r = await getDb().transaction(async (tx) => {
    // Un candado por sorteo (numera en orden) y otro por patente (la ficha).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"sorteo:" + SORTEO_ID}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${d.patente}))`);

    // Releído bajo el candado: dos envíos seguidos del mismo formulario.
    const repetido = await yaParticipa(tx, d.patente, d.email);
    if (repetido) {
      // Un cliente cuyo correo ya participa con otra de sus patentes: ya está.
      if (ficha) return { resultado: { estado: "cliente", participando: true, participanteId: null } as ResultadoSorteo };
      return {
        resultado: {
          estado: "error",
          error:
            repetido === "patente"
              ? "Esta patente ya está participando en el sorteo. ¡Mucha suerte!"
              : "Este correo ya está participando con otra patente. Es una participación por persona.",
        } as ResultadoSorteo,
      };
    }

    let clienteId = ficha?.id ?? null;
    let auditoria: Parameters<typeof insertAuditoria>[0] = [];
    // Nunca ha venido: sin ficha, o ficha sin visitas y sin dueño (plan,
    // compras ni tarjeta).
    const primeraVez = !ficha || ((ficha.visitas || 0) === 0 && !(await fichaConDueno(tx, ficha)));
    if (!ficha) {
      const [existente] = await tx.select({ id: clientes.id }).from(clientes).where(eq(clientes.patente, d.patente)).limit(1);
      if (existente) {
        return { resultado: { estado: "error", error: "Esta patente se acaba de registrar. Vuelve a intentarlo." } as ResultadoSorteo };
      }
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
      email: d.email,
      telefono: d.telefono,
      ficha: modo,
      creadoEn: ahora,
      ...(origen ?? {}),
    });
    return { resultado: null, numero, primeraVez, auditoria };
  });
  if (r.resultado) return r.resultado;
  if (r.auditoria?.length) await insertAuditoria(r.auditoria);

  // Descuento de primera vez (ver primeraVez). Fuera de la transacción: si
  // falla, la persona igual queda participando. Si la patente ya tenía un
  // descuento sin usar (p. ej. el pop-up de la portada),
  // emitirCuponDescuentoPrimeraVez devuelve ese y no crea otro.
  let cupon: Cupon | null = null;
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

  await enviarConfirmacion(d.email, d.nombre, d.patente, r.numero, cupon).catch((error) =>
    console.error("Sorteo: no se pudo enviar la confirmación", error)
  );

  return { estado: "listo", participanteId, numero: r.numero, email: enmascararEmail(d.email), cupon };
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
