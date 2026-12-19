import "server-only";

import { and, eq, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { atribucionCampana, clientes, conversacionesWhatsapp, ventas } from "@/db/schema";
import { TIPO_VENTA_PRODUCTOS } from "@/lib/helpers";
import { enviarPurchaseCtwa } from "@/lib/metaCapiMensajeria";
import type { OrigenCliente, ReferralAnuncioWhatsapp, Venta } from "@/types";
import { esPrimeraVentaAtribuida, fichasPorTelefono, filaAtribucionCtwa, patchAtribucionCliente } from "./ctwa";

// Escrituras de la atribución Click-to-WhatsApp. La lógica de a quién le toca
// está en ./ctwa (pura y con tests); acá solo está el ir y venir con la base.
//
// Nada de este archivo bloquea: si las columnas todavía no existen
// (supabase/atribucion-ctwa-2026-12-01.sql sin aplicar), si Meta se cae o si
// la conversación no está, se anota en el log y se sigue. Ni el mesón ni el
// cobro pueden fallar por una marca de marketing.
//
// Import directo a los módulos y nunca a @/lib/dataAccess: esto se llama DESDE
// dataAccess (ventas, ingresos, clientes, whatsapp) y el barrel haría un ciclo.

/**
 * Copia el anuncio de una conversación a la ficha del cliente recién
 * enlazado. Lo llaman los tres caminos por los que una conversación termina
 * apuntando a un cliente: el bot crea la ficha desde el anuncio, el cliente
 * consulta su patente, o el mesón la engancha por teléfono.
 *
 * El `where ... is null` del update es el seguro contra la carrera: dos
 * caminos a la vez no pueden pisar la atribución que ya quedó.
 */
export async function atribuirAnuncioACliente(conversacionId: string, clienteId: string): Promise<void> {
  const db = getDb();
  const [conversacion] = await db
    .select({
      anuncioOrigen: conversacionesWhatsapp.anuncioOrigen,
      anuncioOrigenEn: conversacionesWhatsapp.anuncioOrigenEn,
      creadoEn: conversacionesWhatsapp.creadoEn,
    })
    .from(conversacionesWhatsapp)
    .where(eq(conversacionesWhatsapp.id, conversacionId))
    .limit(1);
  if (!conversacion?.anuncioOrigen) return;

  const [ficha] = await db
    .select({ origen: clientes.origen, metaAtribuidoEn: clientes.metaAtribuidoEn, creadoEn: clientes.creadoEn })
    .from(clientes)
    .where(eq(clientes.id, clienteId))
    .limit(1);
  if (!ficha) return;

  const patch = patchAtribucionCliente(
    // creadoEn decide si el anuncio trajo a este cliente o solo lo reactivó:
    // una ficha anterior al clic recibe la marca pero no cambia de origen.
    { origen: ficha.origen as OrigenCliente, metaAtribuidoEn: ficha.metaAtribuidoEn, creadoEn: ficha.creadoEn },
    conversacion.anuncioOrigen,
    // anuncioOrigenEn quedó null en las conversaciones marcadas antes de que
    // existiera la columna: ahí la creación del hilo es lo más cercano al clic.
    conversacion.anuncioOrigenEn || conversacion.creadoEn
  );
  if (!patch) return;
  await db.update(clientes).set(patch).where(and(eq(clientes.id, clienteId), isNull(clientes.metaAtribuidoEn)));
}

/**
 * Engancha las conversaciones de WhatsApp que están sueltas (sin cliente_id)
 * al cliente que tiene ese mismo celular, y les copia el anuncio si traían
 * uno. Es lo que recupera a los 73 (de 102) que escribieron desde un anuncio y
 * nunca dejaron sus datos por el chat, pero sí pasaron por el mesón.
 *
 * El número de la conversación viene de Meta siempre en E.164; el de la ficha
 * lo tipea el operador, así que se normaliza ese lado (ver telefonoE164).
 */
export async function vincularConversacionesPorTelefono(pares: { clienteId: string; telefono: string | null | undefined }[]): Promise<void> {
  const porTelefono = fichasPorTelefono(pares);
  if (!porTelefono.size) return;

  // Una sola consulta para todo el lote (una carga de Excel puede traer
  // cientos de fichas): los pares van como un VALUES, con los casts explícitos
  // que Postgres necesita para resolver el tipo de los parámetros.
  const valores = sql.join(
    [...porTelefono].map(([telefono, clienteId]) => sql`(${clienteId}::text, ${telefono}::text)`),
    sql`, `
  );
  const filas = await getDb().execute<{ conversacion_id: string; cliente_id: string; con_anuncio: boolean }>(sql`
    update ${conversacionesWhatsapp} c
    set cliente_id = v.cliente_id
    from (values ${valores}) as v(cliente_id, telefono)
    where c.telefono = v.telefono and c.cliente_id is null
    returning c.id as conversacion_id, v.cliente_id as cliente_id, c.anuncio_origen is not null as con_anuncio
  `);

  for (const fila of filas) {
    if (!fila.con_anuncio) continue;
    await atribuirAnuncioACliente(fila.conversacion_id, fila.cliente_id).catch((error) =>
      console.error("No se pudo atribuir el anuncio al cliente", fila.cliente_id, error)
    );
  }
}

/**
 * Igual que lo anterior pero cuando solo se tienen los ids (ingresos y ventas
 * no traen el celular): lo lee de la ficha. Además atribuye a los que YA
 * tenían su conversación enlazada pero nunca recibieron el anuncio — los 29
 * casos de nov-2026 que quedaron así porque la copia a la ficha todavía no
 * existía. Con esto el código se pone al día solo cuando el cliente vuelve;
 * el script de backfill queda únicamente para los que no vuelvan.
 */
export async function vincularConversacionesDeClientes(clienteIds: string[]): Promise<void> {
  const ids = [...new Set(clienteIds.filter(Boolean))];
  if (!ids.length) return;
  const db = getDb();
  const fichas = await db
    .select({ id: clientes.id, telefono: clientes.telefono })
    .from(clientes)
    .where(and(inArray(clientes.id, ids), isNotNull(clientes.telefono)));
  await vincularConversacionesPorTelefono(fichas.map((f) => ({ clienteId: f.id, telefono: f.telefono })));

  const pendientes = await db
    .select({ conversacionId: conversacionesWhatsapp.id, clienteId: conversacionesWhatsapp.clienteId })
    .from(conversacionesWhatsapp)
    .innerJoin(clientes, eq(clientes.id, conversacionesWhatsapp.clienteId))
    .where(
      and(
        inArray(conversacionesWhatsapp.clienteId, ids),
        isNotNull(conversacionesWhatsapp.anuncioOrigen),
        isNull(clientes.metaAtribuidoEn)
      )
    );
  for (const p of pendientes) {
    if (!p.clienteId) continue;
    await atribuirAnuncioACliente(p.conversacionId, p.clienteId).catch((error) =>
      console.error("No se pudo atribuir el anuncio al cliente", p.clienteId, error)
    );
  }
}

type FichaAtribuida = {
  id: string;
  telefono: string | null;
  email: string | null;
  metaSourceId: string | null;
  metaCtwaClid: string | null;
  metaAtribuidoEn: string;
};

/**
 * Le pasa la atribución del cliente a su primera venta desde el anuncio, deja
 * la fila en atribucion_campana y manda el Purchase a Meta.
 *
 * Se llama desde insertVentas (el único choke point de ventas nuevas, ver
 * @/lib/dataAccess/ventas), así que cubre el mesón, la web, Oneclick y el
 * POS por igual. Antes busca conversaciones sueltas por teléfono: el cliente
 * que escribió desde el anuncio y recién hoy aparece por el mesón queda
 * enganchado y atribuido en la misma pasada.
 */
export async function atribuirVentasCtwa(filas: Venta[]): Promise<void> {
  const conCliente = filas.filter((v) => v.clienteId);
  if (!conCliente.length) return;
  const ids = [...new Set(conCliente.map((v) => v.clienteId))];
  await vincularConversacionesDeClientes(ids).catch((error) =>
    console.error("No se pudieron enganchar conversaciones de WhatsApp por teléfono", error)
  );

  const fichas = await getDb()
    .select({
      id: clientes.id,
      telefono: clientes.telefono,
      email: clientes.email,
      metaSourceId: clientes.metaSourceId,
      metaCtwaClid: clientes.metaCtwaClid,
      metaAtribuidoEn: clientes.metaAtribuidoEn,
    })
    .from(clientes)
    .where(and(inArray(clientes.id, ids), isNotNull(clientes.metaAtribuidoEn)));
  if (!fichas.length) return;

  const porId = new Map(fichas.map((f) => [f.id, f]));
  for (const venta of conCliente) {
    const ficha = porId.get(venta.clienteId);
    if (!ficha?.metaAtribuidoEn) continue;
    await atribuirUnaVenta(venta, ficha as FichaAtribuida).catch((error) =>
      console.error("No se pudo atribuir la venta al anuncio de WhatsApp", venta.id, error)
    );
  }
}

async function atribuirUnaVenta(venta: Venta, ficha: FichaAtribuida): Promise<void> {
  const db = getDb();
  // Solo las del cliente desde el clic: las de antes no se tocan ni compiten.
  // Las de la tienda tampoco: no pasan por insertVentas, así que nunca se
  // atribuyen, y una botella comprada antes dejaba sin anuncio al primer lavado.
  const otras = await db
    .select({ id: ventas.id, fecha: ventas.fecha })
    .from(ventas)
    .where(and(eq(ventas.clienteId, ficha.id), gte(ventas.fecha, ficha.metaAtribuidoEn), ne(ventas.tipo, TIPO_VENTA_PRODUCTOS)));
  if (!esPrimeraVentaAtribuida(venta, ficha.metaAtribuidoEn, otras)) return;

  await db
    .update(ventas)
    .set({ metaSourceId: ficha.metaSourceId, metaCtwaClid: ficha.metaCtwaClid })
    .where(eq(ventas.id, venta.id));

  const fila = filaAtribucionCtwa({
    ventaId: venta.id,
    referral: await referralDelCliente(ficha),
    capturadoEn: ficha.metaAtribuidoEn,
  });
  if (!fila) return;

  // El id es `ctwa-<venta>`: el conflicto significa que esta venta ya se
  // atribuyó y ya se le mandó el evento a Meta, así que no se repite.
  let primeraVez = true;
  try {
    const insertadas = await db.insert(atribucionCampana).values(fila).onConflictDoNothing().returning({ id: atribucionCampana.id });
    primeraVez = insertadas.length > 0;
  } catch (error) {
    // Tabla o columna sin crear: se pierde la fila de campaña, pero el evento
    // igual sale (Meta deduplica por event_id, que es el id de la venta).
    console.error("No se pudo guardar la atribución CTWA de la venta", venta.id, error);
  }
  if (!primeraVez || !ficha.metaCtwaClid) return;

  await enviarPurchaseCtwa({
    ventaId: venta.id,
    valor: venta.montoCobrado ?? venta.precio ?? 0,
    ctwaClid: ficha.metaCtwaClid,
    telefono: ficha.telefono,
    email: ficha.email,
    clienteId: ficha.id,
    fecha: venta.fecha,
  }).catch((error) => console.error("No se pudo mandar el Purchase a la Conversions API de Meta", venta.id, error));
}

/** El referral completo de la conversación del cliente, que es de donde sale
 * el fbclid del source_url. Si el hilo ya no está (o lo rellenó el script de
 * backfill), alcanza con lo que quedó guardado en la ficha. */
async function referralDelCliente(ficha: FichaAtribuida): Promise<ReferralAnuncioWhatsapp> {
  const [conversacion] = await getDb()
    .select({ anuncioOrigen: conversacionesWhatsapp.anuncioOrigen })
    .from(conversacionesWhatsapp)
    .where(and(eq(conversacionesWhatsapp.clienteId, ficha.id), isNotNull(conversacionesWhatsapp.anuncioOrigen)))
    .limit(1);
  return (
    conversacion?.anuncioOrigen ?? {
      source_id: ficha.metaSourceId ?? undefined,
      ctwa_clid: ficha.metaCtwaClid ?? undefined,
    }
  );
}
