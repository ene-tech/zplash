import "server-only";

import { and, desc, eq, gt, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, conversacionesWhatsapp, mensajesWhatsapp } from "@/db/schema";
import { atribuirAnuncioACliente } from "@/lib/atribucion/ctwaGuardar";
import { ENVIADO_POR_AGENTE, uid } from "@/lib/helpers";
import type { ConversacionWhatsapp, DireccionMensajeWhatsapp, EstadoMensajeWhatsapp, FlowStateWhatsapp, MensajeWhatsapp, ReferralAnuncioWhatsapp, TipoMensajeWhatsapp } from "@/types";

type ConversacionRow = typeof conversacionesWhatsapp.$inferSelect;
type MensajeRow = typeof mensajesWhatsapp.$inferSelect;

export function conversacionFromRow(r: ConversacionRow): ConversacionWhatsapp {
  return {
    id: r.id,
    telefono: r.telefono,
    clienteId: r.clienteId || undefined,
    nombreContacto: r.nombreContacto || undefined,
    flowState: r.flowState || undefined,
    ultimoMensajeEn: r.ultimoMensajeEn,
    noLeidos: r.noLeidos,
    etiquetas: r.etiquetas ?? [],
    creadoEn: r.creadoEn,
  };
}

export function mensajeFromRow(r: MensajeRow): MensajeWhatsapp {
  return {
    id: r.id,
    conversacionId: r.conversacionId,
    direccion: r.direccion as DireccionMensajeWhatsapp,
    texto: r.texto,
    tipo: r.tipo as TipoMensajeWhatsapp,
    estado: (r.estado as EstadoMensajeWhatsapp) || undefined,
    whatsappMessageId: r.whatsappMessageId || undefined,
    enviadoPor: r.enviadoPor || undefined,
    error: r.error || undefined,
    creadoEn: r.creadoEn,
  };
}

// `telefono` siempre en formato "+569XXXXXXXX" (ver formatTelefono en
// @/lib/helpers), igual que clientes.telefono, así el enlace por teléfono es
// una comparación directa sin normalizar en cada lookup.
export async function buscarOCrearConversacion(telefono: string, nombreContacto?: string): Promise<ConversacionWhatsapp> {
  const db = getDb();
  const [existente] = await db.select().from(conversacionesWhatsapp).where(eq(conversacionesWhatsapp.telefono, telefono)).limit(1);
  if (existente) {
    if (nombreContacto && nombreContacto !== existente.nombreContacto) {
      await db.update(conversacionesWhatsapp).set({ nombreContacto }).where(eq(conversacionesWhatsapp.id, existente.id));
      return conversacionFromRow({ ...existente, nombreContacto });
    }
    return conversacionFromRow(existente);
  }

  // Solo fichas del lavado: un comprador de la tienda sin auto puede tener el
  // mismo teléfono, y atar la conversación a esa ficha deja al bot sin plan.
  const [cliente] = await db
    .select({ id: clientes.id })
    .from(clientes)
    .where(and(eq(clientes.telefono, telefono), isNotNull(clientes.patente)))
    .limit(1);
  const ahora = new Date().toISOString();
  const nueva = {
    id: uid(),
    telefono,
    clienteId: cliente?.id || null,
    nombreContacto: nombreContacto || null,
    ultimoMensajeEn: ahora,
    noLeidos: 0,
    creadoEn: ahora,
  };
  await db.insert(conversacionesWhatsapp).values(nueva);
  return conversacionFromRow(nueva as ConversacionRow);
}

// Guarda el anuncio solo si la conversación todavía no tenía uno (ver
// anuncioOrigen en @/db/schema/whatsapp): el where evita pisar el primero.
// Si era cliente de antes se sabe al consultar, comparando anuncio_origen_en
// con la primera venta del cliente.
//
// Si el hilo ya venía enlazado a una ficha (buscarOCrearConversacion lo
// engancha por teléfono al crearlo), la atribución se le copia en el acto:
// sin eso el anuncio se quedaba en la conversación y el cliente seguía con
// origen LOCAL.
export async function marcarAnuncioOrigen(conversacionId: string, referral: ReferralAnuncioWhatsapp): Promise<void> {
  const [fila] = await getDb()
    .update(conversacionesWhatsapp)
    .set({ anuncioOrigen: referral, anuncioOrigenEn: new Date().toISOString() })
    .where(and(eq(conversacionesWhatsapp.id, conversacionId), isNull(conversacionesWhatsapp.anuncioOrigen)))
    .returning({ clienteId: conversacionesWhatsapp.clienteId });
  if (fila?.clienteId) {
    await atribuirAnuncioACliente(conversacionId, fila.clienteId).catch((e) =>
      console.error("No se pudo copiar el anuncio de origen a la ficha del cliente", fila.clienteId, e)
    );
  }
}

// `null` limpia el flujo (lo completó, lo canceló, o escribió "hola"/"menu"
// a mitad de camino, ver responderMensaje en @/lib/whatsapp/router).
export async function actualizarFlowStateConversacion(conversacionId: string, flowState: FlowStateWhatsapp | null): Promise<void> {
  await getDb().update(conversacionesWhatsapp).set({ flowState }).where(eq(conversacionesWhatsapp.id, conversacionId));
}

// Enlaza la conversación al Cliente recién pre-registrado desde el flujo de
// descuento de primera vez (ver manejarPasoRegistroDescuento) — mismo campo
// que buscarOCrearConversacion enlaza por teléfono al crear la conversación,
// pero acá se completa después porque el Cliente no existía todavía cuando
// el número escribió su primer mensaje.
// Si el hilo trae un anuncio Click-to-WhatsApp, acá es donde el anuncio pasa
// de la conversación a la ficha (ver atribuirAnuncioACliente): este es el
// único punto por el que un hilo queda apuntando a un cliente, así que cubre
// el registro desde el anuncio, la consulta de patente y el enganche por
// teléfono del mesón. Best-effort: nunca puede cortar la respuesta del bot.
export async function vincularClienteConversacion(conversacionId: string, clienteId: string): Promise<void> {
  await getDb().update(conversacionesWhatsapp).set({ clienteId }).where(eq(conversacionesWhatsapp.id, conversacionId));
  await atribuirAnuncioACliente(conversacionId, clienteId).catch((e) =>
    console.error("No se pudo copiar el anuncio de origen a la ficha del cliente", clienteId, e)
  );
}

type NuevoMensaje = {
  id: string;
  conversacionId: string;
  direccion: DireccionMensajeWhatsapp;
  texto: string;
  tipo?: TipoMensajeWhatsapp;
  estado?: EstadoMensajeWhatsapp;
  whatsappMessageId?: string;
  enviadoPor?: string;
  error?: string;
};

export async function insertarMensaje(m: NuevoMensaje): Promise<MensajeWhatsapp> {
  const db = getDb();
  const ahora = new Date().toISOString();
  const row = {
    id: m.id,
    conversacionId: m.conversacionId,
    direccion: m.direccion,
    texto: m.texto,
    tipo: m.tipo || "texto",
    estado: m.estado || null,
    whatsappMessageId: m.whatsappMessageId || null,
    enviadoPor: m.enviadoPor || null,
    error: m.error || null,
    creadoEn: ahora,
  };
  await db.insert(mensajesWhatsapp).values(row);
  await db
    .update(conversacionesWhatsapp)
    .set({
      ultimoMensajeEn: ahora,
      noLeidos: m.direccion === "entrante" ? sql`${conversacionesWhatsapp.noLeidos} + 1` : conversacionesWhatsapp.noLeidos,
    })
    .where(eq(conversacionesWhatsapp.id, m.conversacionId));
  return mensajeFromRow(row as MensajeRow);
}

// `motivo` solo llega cuando el webhook de status trae un fallo (estado
// "fallido"); en un status normal (enviado -> entregado -> leido) va undefined y
// NO se toca la columna `error`, para no borrar el motivo que ya haya dejado
// enviarMensajePlantilla al momento del envio.
export async function actualizarEstadoMensaje(whatsappMessageId: string, estado: EstadoMensajeWhatsapp, motivo?: string): Promise<void> {
  try {
    await getDb()
      .update(mensajesWhatsapp)
      .set(motivo ? { estado, error: motivo } : { estado })
      .where(eq(mensajesWhatsapp.whatsappMessageId, whatsappMessageId));
  } catch (error) {
    console.error("Error actualizando estado de mensaje WhatsApp", whatsappMessageId, error);
  }
}

// Meta responde (#131026) cuando el número no tiene WhatsApp. Un solo fallo
// no basta: también sale con una app vieja, y Meta a veces manda "failed" y
// después "read" del mismo mensaje (pasó el 28-sep-2026). Se vacía el celular
// cuando falló en 2 días distintos y ese número nunca recibió ni mandó nada;
// el operador lo pide de nuevo en la próxima visita (la ficha queda
// incompleta, ver useOperadorFoundResult). El número viejo queda en
// conversaciones_whatsapp.telefono, enlazado por cliente_id.
export async function vaciarTelefonoSinWhatsapp(whatsappMessageId: string): Promise<string[]> {
  const filas = await getDb().execute<{ id: string }>(sql`
    with tel as (
      select c.telefono from ${mensajesWhatsapp} m
      join ${conversacionesWhatsapp} c on c.id = m.conversacion_id
      where m.whatsapp_message_id = ${whatsappMessageId}
    ), historial as (
      select
        count(distinct (m.creado_en at time zone 'America/Santiago')::date)
          filter (where m.estado = 'fallido' and m.error like '(#131026)%') as dias_fallidos,
        count(*) filter (where m.estado in ('entregado', 'leido') or m.direccion = 'entrante') as recibidos
      from ${mensajesWhatsapp} m
      join ${conversacionesWhatsapp} c on c.id = m.conversacion_id
      where c.telefono = (select telefono from tel)
    )
    update ${clientes} set telefono = null
    where telefono = (select telefono from tel)
      and (select dias_fallidos from historial) >= 2
      and (select recibidos from historial) = 0
    returning id
  `);
  return [...filas].map((f) => f.id);
}

export async function listarConversaciones(): Promise<ConversacionWhatsapp[]> {
  const rows = await getDb().select().from(conversacionesWhatsapp).orderBy(desc(conversacionesWhatsapp.ultimoMensajeEn));
  return rows.map(conversacionFromRow);
}

export async function listarMensajes(conversacionId: string, limite = 100): Promise<MensajeWhatsapp[]> {
  const rows = await getDb()
    .select()
    .from(mensajesWhatsapp)
    .where(eq(mensajesWhatsapp.conversacionId, conversacionId))
    .orderBy(desc(mensajesWhatsapp.creadoEn))
    .limit(limite);
  return rows.map(mensajeFromRow).reverse();
}

export async function actualizarEtiquetasConversacion(conversacionId: string, etiquetas: string[]): Promise<void> {
  await getDb().update(conversacionesWhatsapp).set({ etiquetas }).where(eq(conversacionesWhatsapp.id, conversacionId));
}

export async function marcarConversacionLeida(conversacionId: string): Promise<void> {
  await getDb().update(conversacionesWhatsapp).set({ noLeidos: 0 }).where(eq(conversacionesWhatsapp.id, conversacionId));
}

// Ids de Cliente que ya recibieron esta plantilla (por metaNombre, no por
// plantillaWhatsappId — un envío masivo queda registrado en mensajes_whatsapp
// como texto "[Plantilla: <metaNombre>]", ver enviarMensajePlantilla en
// @/lib/whatsapp/enviar, no hay tabla propia de "campaña") desde `desdeISO`.
// Usado por WebSettingsMensajesUnicosTab para excluir automáticamente a
// quien ya recibió el envío en curso al reabrir la pantalla — un envío
// masivo grande se manda ahora en varios lotes (ver CLIENTES_POR_LOTE) y si
// el admin tiene que reintentar tras un corte a mitad de camino, no hay que
// volver a mandarle a quien ya le llegó.
export async function clienteIdsConMensajePlantilla(metaNombre: string, desdeISO: string): Promise<string[]> {
  const rows = await getDb()
    .selectDistinct({ clienteId: conversacionesWhatsapp.clienteId })
    .from(mensajesWhatsapp)
    .innerJoin(conversacionesWhatsapp, eq(conversacionesWhatsapp.id, mensajesWhatsapp.conversacionId))
    .where(and(eq(mensajesWhatsapp.texto, `[Plantilla: ${metaNombre}]`), gt(mensajesWhatsapp.creadoEn, desdeISO), isNotNull(conversacionesWhatsapp.clienteId)));
  return rows.map((r) => r.clienteId!);
}

// Ventana de 24h de Meta: fuera de ella solo se puede responder con una
// plantilla pre-aprobada, no con texto libre (ver enviarMensajeTexto en
// @/lib/whatsapp/enviar). Se calcula contra el último mensaje ENTRANTE, no
// contra el último mensaje en general.
export async function dentroVentana24h(conversacionId: string): Promise<boolean> {
  const hace24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [ultimo] = await getDb()
    .select({ id: mensajesWhatsapp.id })
    .from(mensajesWhatsapp)
    .where(and(eq(mensajesWhatsapp.conversacionId, conversacionId), eq(mensajesWhatsapp.direccion, "entrante"), gt(mensajesWhatsapp.creadoEn, hace24h)))
    .limit(1);
  return !!ultimo;
}

// Cuando alguien del equipo le escribe a mano al cliente (enviarMensajeManual,
// o el cupón por texto libre), el bot se calla en esa conversación por
// `horas` desde el último mensaje manual — si no, el menú se cruzaba con la
// respuesta de la persona. Se reconoce por tipo "texto" + enviadoPor: el bot
// manda texto sin enviadoPor, reglas y masivos mandan plantillas.
// ¿Le mandamos una plantilla (campaña o regla) a esta conversación en las
// últimas `horas`? El que contesta a eso tiene una intención concreta —
// "¿cuántos lavados son?", "cambié de auto"— que el menú no resuelve, y hasta
// sep-2026 nadie se enteraba: 29 respuestas a la campaña de primavera
// recibieron solo el menú. Ver avisarGerencia en @/app/api/whatsapp/route.ts.
export async function recibioPlantillaReciente(conversacionId: string, horas = 48): Promise<boolean> {
  const desde = new Date(Date.now() - horas * 60 * 60 * 1000).toISOString();
  const [ultimo] = await getDb()
    .select({ id: mensajesWhatsapp.id })
    .from(mensajesWhatsapp)
    .where(
      and(
        eq(mensajesWhatsapp.conversacionId, conversacionId),
        eq(mensajesWhatsapp.direccion, "saliente"),
        eq(mensajesWhatsapp.tipo, "plantilla"),
        gt(mensajesWhatsapp.creadoEn, desde)
      )
    )
    .limit(1);
  return !!ultimo;
}

/** Mensaje escrito a mano por alguien del equipo (el criterio de arriba). */
export function escritoPorPersona() {
  return and(
    eq(mensajesWhatsapp.direccion, "saliente"),
    eq(mensajesWhatsapp.tipo, "texto"),
    isNotNull(mensajesWhatsapp.enviadoPor),
    // El agente con IA firma sus respuestas pero no es una persona.
    ne(mensajesWhatsapp.enviadoPor, ENVIADO_POR_AGENTE)
  );
}

export async function humanoAtendiendo(conversacionId: string, horas = 12): Promise<boolean> {
  const desde = new Date(Date.now() - horas * 60 * 60 * 1000).toISOString();
  const [ultimo] = await getDb()
    .select({ id: mensajesWhatsapp.id })
    .from(mensajesWhatsapp)
    .where(and(eq(mensajesWhatsapp.conversacionId, conversacionId), escritoPorPersona(), gt(mensajesWhatsapp.creadoEn, desde)))
    .limit(1);
  return !!ultimo;
}

