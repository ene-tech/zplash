import "server-only";
import crypto from "crypto";
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db";
import { clientes, cupones, enviosTickets } from "@/db/schema";
import { insertAuditoria } from "@/lib/dataAccess/auditoria";
import { cuponFromRow } from "@/lib/dataAccess/cupones";
import { fmtCaducidad, uid } from "@/lib/helpers";
import { generarCodigoCupon } from "@/lib/helpers/cupones";
import { envolverHtmlBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { enviarSms } from "@/lib/sms/enviar";
import { esTicketGestionable, loteIdDeTicket } from "@/lib/ticketsGestion";
import { asuntoAviso, htmlAviso, limpiarNombreRemitente, smsAviso, type DatosAviso, type DatosDestinatario } from "./textos";

const USUARIO = "Regalo de tickets";
export const MAX_ENVIOS_LISTA = 30;
/** Cada envío es un correo y un SMS pagado. Topes en 24 h, contando también los
 * anulados (anular devuelve el ticket, no el cupo): sin esto, enviar y anular en
 * bucle con un solo ticket mandaba SMS sin fin a cualquier número. 30 por
 * cuenta alcanza para repartir a una flota. */
export const MAX_ENVIOS_DIA_CUENTA = 30;
export const MAX_ENVIOS_DIA_CELULAR = 3;

type Resultado<T> = ({ ok: true } & T) | { ok: false; error: string; status?: number };

// Tickets del dueño que se pueden mandar: suyos, sin usar, vigentes y abiertos
// (sin patentes). Uno que ya configuró para sus autos no se manda: primero
// lo deja abierto de nuevo en "Configurar".
const ticketLibre = (emailDueno: string) =>
  and(
    sql`lower(${cupones.email}) = ${emailDueno}`,
    eq(cupones.tipo, "vale"),
    eq(cupones.usado, false),
    sql`${cupones.fechaCaducidad} > now()`,
    or(isNull(cupones.patentesAutorizadas), sql`jsonb_array_length(${cupones.patentesAutorizadas}) = 0`)
  );

// Los del envío que todavía sirven y siguen a nombre de quien los recibió, con
// o sin patentes: si el destinatario tiene Mi Cuenta pudo configurarlos antes
// de registrar, y igual cuentan para registrar o anular.
const ticketVivoDe = (email: string) =>
  and(sql`lower(${cupones.email}) = ${email}`, eq(cupones.tipo, "vale"), eq(cupones.usado, false), sql`${cupones.fechaCaducidad} > now()`);

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
/** Códigos que no existen todavía en la base. */
async function codigosNuevos(tx: Tx, n: number): Promise<string[]> {
  const nuevos: string[] = [];
  while (nuevos.length < n) {
    const codigo = generarCodigoCupon(new Set(nuevos));
    const [ya] = await tx.select({ codigo: cupones.codigo }).from(cupones).where(eq(cupones.codigo, codigo)).limit(1);
    if (!ya) nuevos.push(codigo);
  }
  return nuevos;
}

function nuevoToken(): string {
  return crypto.randomBytes(12).toString("base64url");
}

/** Manda `cantidad` tickets libres de un pack de la cuenta a otra persona: pasan
 * a su correo (le aparecen en su Mi Cuenta) y le llega correo + SMS con el link
 * para registrar su patente. Se mandan los que vencen antes. */
export async function enviarTickets(p: {
  emailSesion: string;
  nombreSesion: string | null;
  loteId: string;
  cantidad: number;
  destinatario: DatosDestinatario;
  regalo: boolean;
}): Promise<Resultado<{ id: string; cantidad: number }>> {
  const emailDueno = p.emailSesion.trim().toLowerCase();
  if (!/^[A-Za-z0-9-]{4,80}$/.test(p.loteId)) return { ok: false, error: "Pack inválido", status: 400 };
  if (!Number.isInteger(p.cantidad) || p.cantidad < 1 || p.cantidad > 500) return { ok: false, error: "Cantidad inválida", status: 400 };

  const db = getDb();
  const r = await db.transaction(async (tx) => {
    // Un lock por cuenta: dos envíos simultáneos no se saltan el tope.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"envios:" + emailDueno}))`);
    const desde = new Date(Date.now() - 86400000).toISOString();
    const [{ cuenta, celular }] = await tx
      .select({
        cuenta: sql<number>`count(*) filter (where lower(${enviosTickets.compradorEmail}) = ${emailDueno})::int`,
        celular: sql<number>`count(*) filter (where ${enviosTickets.destinatarioTelefono} = ${p.destinatario.telefono})::int`,
      })
      .from(enviosTickets)
      .where(sql`${enviosTickets.creadoEn} > ${desde}`);
    if (cuenta >= MAX_ENVIOS_DIA_CUENTA) {
      return { ok: false as const, error: `Puedes hacer hasta ${MAX_ENVIOS_DIA_CUENTA} envíos al día. Intenta mañana.`, status: 429 };
    }
    if (celular >= MAX_ENVIOS_DIA_CELULAR) {
      return { ok: false as const, error: "Ese celular ya recibió varios envíos hoy. Intenta mañana.", status: 429 };
    }
    const filas = await tx
      .select()
      .from(cupones)
      .where(and(like(cupones.id, `${p.loteId}-%`), ticketLibre(emailDueno)))
      .orderBy(asc(cupones.fechaCaducidad), asc(cupones.numeroLote))
      .for("update");
    const libres = filas.map(cuponFromRow).filter((c) => esTicketGestionable(c) && loteIdDeTicket(c.id) === p.loteId);
    if (!libres.length) return { ok: false as const, error: "Este pack ya no tiene tickets libres para enviar", status: 409 };
    if (libres.length < p.cantidad) {
      return { ok: false as const, error: `Solo te ${libres.length === 1 ? "queda 1 ticket libre" : `quedan ${libres.length} tickets libres`} en este pack`, status: 409 };
    }
    const elegidos = libres.slice(0, p.cantidad);
    const codigos = elegidos.map((c) => c.codigo);
    await tx.update(cupones).set({ email: p.destinatario.email }).where(inArray(cupones.codigo, codigos));
    const envio = {
      id: uid(),
      token: nuevoToken(),
      compradorEmail: emailDueno,
      compradorNombre: limpiarNombreRemitente(p.nombreSesion) || null,
      destinatarioNombre: p.destinatario.nombre,
      destinatarioEmail: p.destinatario.email,
      destinatarioTelefono: p.destinatario.telefono,
      regalo: p.regalo,
      cantidad: codigos.length,
      codigos,
    };
    await tx.insert(enviosTickets).values(envio);
    const vence = elegidos.map((c) => c.fechaCaducidad).sort()[0];
    return { ok: true as const, envio, vence };
  });
  if (!r.ok) return r;

  const aviso: DatosAviso = {
    regalo: r.envio.regalo,
    remitente: r.envio.compradorNombre || "",
    destinatario: r.envio.destinatarioNombre,
    cantidad: r.envio.cantidad,
    codigos: r.envio.codigos,
    vence: fmtCaducidad(r.vence),
    token: r.envio.token,
  };
  // Después de responder: si el correo o el SMS fallan, el envío igual quedó
  // hecho (los tickets ya son del destinatario y el comprador ve el estado).
  after(async () => {
    await enviarCorreoTransaccional({
      to: r.envio.destinatarioEmail,
      subject: asuntoAviso(aviso),
      html: envolverHtmlBase(htmlAviso(aviso), { boton: false }),
    }).catch((error) => console.error("Error enviando el correo de tickets enviados", r.envio.id, error));
    await enviarSms({ telefono: r.envio.destinatarioTelefono, texto: smsAviso(aviso), campana: "envio_tickets", enviadoPor: USUARIO }).catch((error) =>
      console.error("Error enviando el SMS de tickets enviados", r.envio.id, error)
    );
  });
  return { ok: true, id: r.envio.id, cantidad: r.envio.cantidad };
}

/** El comprador se arrepiente antes de que el destinatario registre su patente:
 * vuelven a su cuenta, abiertos, los tickets que sigan sin usar. Con código
 * NUEVO: el correo y el SMS del envío traían los de antes, y con esos el
 * destinatario igual lavaría en el mesón. */
export async function anularEnvio(emailSesion: string, envioId: string): Promise<Resultado<{ devueltos: number }>> {
  const emailDueno = emailSesion.trim().toLowerCase();
  return getDb().transaction(async (tx) => {
    const [envio] = await tx
      .select()
      .from(enviosTickets)
      .where(and(eq(enviosTickets.id, envioId), sql`lower(${enviosTickets.compradorEmail}) = ${emailDueno}`))
      .for("update");
    if (!envio) return { ok: false as const, error: "Envío no encontrado", status: 404 };
    if (envio.anuladoEn) return { ok: false as const, error: "Este envío ya estaba anulado", status: 409 };
    if (envio.registradoEn) return { ok: false as const, error: "Ya no se puede anular: la persona registró su patente", status: 409 };
    const vivos = await tx
      .select({ id: cupones.id })
      .from(cupones)
      .where(and(inArray(cupones.codigo, envio.codigos), ticketVivoDe(envio.destinatarioEmail.toLowerCase())))
      .for("update");
    if (!vivos.length) {
      return { ok: false as const, error: "Ya no se puede anular: esos tickets ya se usaron, vencieron o se volvieron a enviar", status: 409 };
    }
    const codigos = await codigosNuevos(tx, vivos.length);
    for (const [i, t] of vivos.entries()) {
      await tx.update(cupones).set({ email: emailDueno, patentesAutorizadas: null, codigo: codigos[i] }).where(eq(cupones.id, t.id));
    }
    await tx.update(enviosTickets).set({ anuladoEn: new Date().toISOString() }).where(eq(enviosTickets.id, envio.id));
    return { ok: true as const, devueltos: vivos.length };
  });
}

export type EstadoEnvio = "pendiente" | "registrado" | "anulado";
const estadoDe = (e: { anuladoEn: string | null; registradoEn: string | null }): EstadoEnvio =>
  e.anuladoEn ? "anulado" : e.registradoEn ? "registrado" : "pendiente";

/** Los envíos que hizo la cuenta, para la lista "Enviados" de Mis tickets. */
export async function enviosDeLaCuenta(emailSesion: string) {
  const db = getDb();
  const filas = await db
    .select()
    .from(enviosTickets)
    .where(sql`lower(${enviosTickets.compradorEmail}) = ${emailSesion.trim().toLowerCase()}`)
    .orderBy(desc(enviosTickets.creadoEn))
    .limit(MAX_ENVIOS_LISTA);
  const codigos = filas.flatMap((f) => f.codigos);
  const usados = new Set(
    codigos.length
      ? (await db.select({ codigo: cupones.codigo }).from(cupones).where(and(inArray(cupones.codigo, codigos), eq(cupones.usado, true)))).map((c) => c.codigo)
      : []
  );
  return filas.map((f) => ({
    id: f.id,
    destinatarioNombre: f.destinatarioNombre,
    destinatarioEmail: f.destinatarioEmail,
    regalo: f.regalo,
    cantidad: f.cantidad,
    usados: f.codigos.filter((c) => usados.has(c)).length,
    estado: estadoDe(f),
    patente: f.patente,
    creadoEn: f.creadoEn,
  }));
}

/** Lo que muestra /regalo/TOKEN. Solo lo justo: quien tiene el link es el
 * destinatario, pero un link reenviado no tiene por qué mostrar correos. */
export async function envioPorToken(token: string) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(token)) return null;
  const [envio] = await getDb().select().from(enviosTickets).where(eq(enviosTickets.token, token)).limit(1);
  if (!envio) return null;
  const tickets = (await getDb().select().from(cupones).where(inArray(cupones.codigo, envio.codigos))).map(cuponFromRow);
  const ahora = new Date().toISOString();
  const vivos = tickets.filter((t) => !t.usado && t.fechaCaducidad > ahora);
  return {
    regalo: envio.regalo,
    remitente: envio.compradorNombre || "",
    destinatario: envio.destinatarioNombre,
    cantidad: envio.cantidad,
    disponibles: vivos.length,
    vence: (vivos.length ? vivos : tickets).map((t) => t.fechaCaducidad).sort()[0] ?? null,
    estado: estadoDe(envio),
    patente: envio.patente,
  };
}

/** El destinatario escribe su patente en /regalo/TOKEN: sus tickets quedan
 * para esa patente y en el local lava con solo decirla. Si la patente no
 * tiene ficha, se crea con sus datos; una ficha que ya existe no se toca. */
export async function registrarPatenteEnvio(token: string, patente: string): Promise<Resultado<{ patente: string; cantidad: number }>> {
  const r = await getDb().transaction(async (tx) => {
    const [envio] = await tx.select().from(enviosTickets).where(eq(enviosTickets.token, token)).for("update");
    if (!envio) return { ok: false as const, error: "Este link no existe", status: 404 };
    if (envio.anuladoEn) return { ok: false as const, error: "Quien te lo envió lo anuló. Si crees que es un error, pídele que te lo mande de nuevo.", status: 409 };
    if (envio.registradoEn) {
      return envio.patente === patente
        ? { ok: true as const, patente, cantidad: envio.cantidad }
        : { ok: false as const, error: `Estos lavados ya están registrados para la patente ${envio.patente}.`, status: 409 };
    }
    const vivos = await tx
      .select({ id: cupones.id })
      .from(cupones)
      .where(and(inArray(cupones.codigo, envio.codigos), ticketVivoDe(envio.destinatarioEmail.toLowerCase())))
      .for("update");
    if (!vivos.length) return { ok: false as const, error: "Estos lavados ya no están disponibles: se usaron o vencieron.", status: 409 };
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${patente}))`);
    const [ficha] = await tx.select({ id: clientes.id, nonGrato: clientes.nonGrato }).from(clientes).where(eq(clientes.patente, patente)).limit(1);
    if (ficha?.nonGrato) return { ok: false as const, error: "Esta patente no puede recibir lavados. Comunícate con el local.", status: 403 };

    let fichaNueva: Record<string, unknown> | null = null;
    if (!ficha) {
      fichaNueva = {
        id: uid(),
        nombre: envio.destinatarioNombre,
        patente,
        telefono: envio.destinatarioTelefono,
        email: envio.destinatarioEmail,
        plan: "",
        vencimiento: null,
        origen: "WEB",
        visitas: 0,
        creadoEn: new Date().toISOString(),
        creadoPor: USUARIO,
      };
      await tx.insert(clientes).values(fichaNueva as typeof clientes.$inferInsert);
    }
    const asignados = await tx
      .update(cupones)
      .set({ patentesAutorizadas: [patente] })
      .where(inArray(cupones.id, vivos.map((v) => v.id)))
      .returning({ codigo: cupones.codigo });
    await tx.update(enviosTickets).set({ patente, registradoEn: new Date().toISOString() }).where(eq(enviosTickets.id, envio.id));
    return { ok: true as const, patente, cantidad: asignados.length, fichaNueva };
  });
  if (r.ok && "fichaNueva" in r && r.fichaNueva) {
    await insertAuditoria([{ tabla: "clientes", registroId: String(r.fichaNueva.id), accion: "insert", datosAnteriores: null, datosNuevos: r.fichaNueva, usuario: USUARIO }]);
  }
  return r.ok ? { ok: true, patente: r.patente, cantidad: r.cantidad } : r;
}
