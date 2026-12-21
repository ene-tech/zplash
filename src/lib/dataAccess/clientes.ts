import "server-only";

import { and, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb, type DbOrTx } from "@/db";
import {
  citas,
  clientes,
  conversacionesWhatsapp,
  correosAutomaticos,
  cupones,
  disparosReglaCorreo,
  disparosReglaWhatsapp,
  empresas,
  ingresos,
  opiniones,
  politicasAceptadas,
  suscripcionesOneclick,
  ventas,
} from "@/db/schema";
import { vincularConversacionesPorTelefono } from "@/lib/atribucion/ctwaGuardar";
import { POLITICAS_VERSION } from "@/lib/politicas";
import { ESTADOS_TARJETA_VIVA, mismaPersona, sigueVigenteHoy, uid } from "@/lib/helpers";
import type { Cliente, ClientePatch } from "@/types";
import { insertAuditoria } from "./auditoria";
import { upsertRows } from "./shared";

export async function getClientesByIds(ids: string[]): Promise<Cliente[]> {
  if (!ids.length) return [];
  const rows = await getDb().select().from(clientes).where(inArray(clientes.id, ids));
  // En el orden de `ids` (el de la sesión): Postgres no garantiza ninguno y
  // una ficha recién editada (ej. su alias) salía en otro lugar, así que la
  // tarjeta saltaba de posición en Mi Cuenta.
  const pos = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
  return rows.map(clienteFromRow);
}

// Usado por solicitarCambioPatente (@/lib/serverActions/clientes) para chequear que la
// nueva patente solicitada no choque con la de otro cliente ya existente
// (misma restricción única que protege `patente` al guardar).
export async function buscarClientePorPatente(patente: string): Promise<Cliente | null> {
  const [row] = await getDb().select().from(clientes).where(eq(clientes.patente, patente)).limit(1);
  return row ? clienteFromRow(row) : null;
}

// Usado por el login por OTP del Portal Cliente (@/app/api/cliente/otp):
// clientes.email no es único, así que un mismo correo puede resolver a
// varias filas (varias patentes de una misma persona) — la sesión que arma
// otp/verificar/route.ts cubre todas las que devuelva esta consulta.
// Comparación case-insensitive (mismo criterio que aplicarPagoPackEmpresa)
// porque clientes.email no siempre quedó guardado en minúsculas.
export async function buscarClientesPorEmail(email: string): Promise<Cliente[]> {
  if (!email) return [];
  const rows = await getDb()
    .select()
    .from(clientes)
    // Solo fichas con auto: el portal es por vehículo, y un comprador de la
    // tienda sin patente no tiene nada que ver ahí.
    .where(and(sql`lower(${clientes.email}) = ${email.toLowerCase()}`, isNotNull(clientes.patente)));
  return rows.map(clienteFromRow);
}

type ClienteRow = typeof clientes.$inferSelect;

export function clienteToRow(c: Cliente): typeof clientes.$inferInsert {
  return {
    id: c.id,
    nombre: c.nombre,
    // "" (comprador sin auto) se guarda NULL: el índice único es parcial.
    patente: c.patente || null,
    telefono: c.telefono || null,
    email: c.email || null,
    vehiculo: c.vehiculo || null,
    plan: c.plan || null,
    ilimitadoHasta: c.ilimitadoHasta || null,
    aceptoX5En: c.aceptoX5En || null,
    tipoDocumento: c.tipoDocumento || null,
    razonSocial: c.razonSocial || null,
    rut: c.rut || null,
    direccion: c.direccion || null,
    giro: c.giro || null,
    vencimiento: c.vencimiento || null,
    patentePendiente: c.patentePendiente || null,
    patentePendienteDesde: c.patentePendienteDesde || null,
    fechaContratacion: c.fechaContratacion || null,
    suscripcionCanceladaEn: c.suscripcionCanceladaEn || null,
    renovacionAutoWooDesde: c.renovacionAutoWooDesde || null,
    precioPlanHeredado: c.precioPlanHeredado ?? null,
    sinComunicacionAuto: !!c.sinComunicacionAuto,
    nonGrato: !!c.nonGrato,
    invitacionVipHasta: c.invitacionVipHasta || null,
    origen: c.origen || "LOCAL",
    visitas: c.visitas || 0,
    ultimaVisita: c.ultimaVisita || null,
    ultimaRenovacion: c.ultimaRenovacion || null,
    creadoEn: c.creadoEn,
    creadoPor: c.creadoPor || null,
  };
}

export function clienteFromRow(r: ClienteRow): Cliente {
  return {
    id: r.id,
    nombre: r.nombre,
    patente: r.patente || "",
    telefono: r.telefono || undefined,
    email: r.email || undefined,
    vehiculo: r.vehiculo || undefined,
    alias: r.alias || undefined,
    plan: r.plan || undefined,
    ilimitadoHasta: r.ilimitadoHasta || null,
    aceptoX5En: r.aceptoX5En || null,
    tipoDocumento: (r.tipoDocumento as Cliente["tipoDocumento"]) || undefined,
    razonSocial: r.razonSocial || undefined,
    rut: r.rut || undefined,
    direccion: r.direccion || undefined,
    giro: r.giro || undefined,
    vencimiento: r.vencimiento || null,
    patentePendiente: r.patentePendiente || undefined,
    patentePendienteDesde: r.patentePendienteDesde || undefined,
    fechaContratacion: r.fechaContratacion || null,
    suscripcionCanceladaEn: r.suscripcionCanceladaEn || null,
    renovacionAutoWooDesde: r.renovacionAutoWooDesde || null,
    precioPlanHeredado: r.precioPlanHeredado ?? null,
    sinComunicacionAuto: r.sinComunicacionAuto,
    nonGrato: r.nonGrato,
    invitacionVipHasta: r.invitacionVipHasta || null,
    origen: (r.origen as Cliente["origen"]) || "LOCAL",
    visitas: r.visitas || 0,
    ultimaVisita: r.ultimaVisita || undefined,
    ultimaRenovacion: r.ultimaRenovacion || undefined,
    creadoEn: r.creadoEn,
    creadoPor: r.creadoPor || undefined,
  };
}

// `nuevos` son altas: se insertan completas, igual que antes. `actualizaciones`
// son ediciones de filas que ya existen en la base: se escriben campo por
// campo (solo las columnas presentes en `patch`), no la fila completa — así
// una sesión con una copia desactualizada del cliente nunca pisa en la base
// un campo que ella nunca tocó (ver memoria del caso HERNAN, 2026-07-27, y el
// comentario de patchDeCliente en @/lib/helpers/clientes).
export async function upsertClientes(
  nuevos: Cliente[],
  actualizaciones: { anterior: Cliente; patch: ClientePatch }[] = []
): Promise<boolean> {
  let ok = true;

  if (nuevos.length) {
    try {
      await upsertRows(clientes, clientes.id, nuevos.map(clienteToRow));
    } catch (error) {
      // El upsert en lote (un solo INSERT ... ON CONFLICT(id) para todas las
      // filas) falla completo si UNA sola fila choca con la restricción única
      // de `patente` — por ejemplo, otro admin registró esa patente después de
      // que este navegador cargó sus datos (la carga masiva por Excel detecta
      // duplicados contra la copia en memoria, no contra la base), o dos filas
      // del mismo Excel normalizan a la misma patente. Sin este fallback, se
      // perdían en pantalla TODOS los clientes del lote — incluidos los
      // legítimos — hasta recargar la página, sin indicar cuál fue el
      // problema. Acá se reintenta fila por fila para aislar solo la(s)
      // fila(s) realmente conflictivas y no perder el resto.
      console.error("Error guardando clientes nuevos en lote, reintentando fila por fila", error);
      for (const row of nuevos) {
        try {
          await upsertRows(clientes, clientes.id, [clienteToRow(row)]);
        } catch (errorFila) {
          ok = false;
          console.error("No se pudo guardar el cliente (probable choque de patente con otro id)", row.id, row.patente, errorFila);
        }
      }
    }
    // Una patente que nace como ficha propia pudo ser el cambio pedido por otra.
    for (const row of nuevos) await absorberSolicitudCambioPatente(row.id, row.patente);
  }

  for (const { anterior, patch } of actualizaciones) {
    const set = columnasDelPatch(anterior, patch);
    if (!Object.keys(set).length) continue; // patch sin campos reales (solo id): nada que escribir
    try {
      await getDb().transaction(async (tx) => {
        await tx.update(clientes).set(set).where(eq(clientes.id, patch.id));
        if (patch.patente && anterior.patente && patch.patente !== anterior.patente) {
          await moverTarjetaDePatente(tx, anterior.patente, patch.patente);
        }
      });
    } catch (error) {
      ok = false;
      console.error("No se pudo actualizar el cliente", patch.id, error);
    }
  }

  // Celular nuevo o corregido: puede ser el de alguien que escribió desde un
  // anuncio Click-to-WhatsApp y cuyo hilo quedó suelto (sin ficha). Se engancha
  // y se le copia el anuncio a la ficha en segundo plano — ver
  // vincularConversacionesPorTelefono. Es una sola consulta para todo el lote,
  // y en after() para no hacerle esperar al operador ni poder tumbar el
  // guardado de la ficha, que es lo único que importa acá.
  const conTelefono = [
    ...nuevos.filter((c) => c.telefono).map((c) => ({ clienteId: c.id, telefono: c.telefono })),
    ...actualizaciones.filter(({ patch }) => "telefono" in patch).map(({ patch }) => ({ clienteId: patch.id, telefono: patch.telefono })),
  ];
  if (conTelefono.length) {
    after(() =>
      vincularConversacionesPorTelefono(conTelefono).catch((error) =>
        console.error("Error enganchando conversaciones de WhatsApp por el teléfono del cliente", error)
      )
    );
  }

  return ok;
}

// El cobro mensual busca la ficha por la patente de la suscripción (ver
// cobrarSuscripcion): si la ficha cambia de patente y la tarjeta se queda con
// la vieja, al mes siguiente se le cobra igual, el plan se le renueva a un
// "Cliente Web" nuevo y el auto de verdad queda vencido.
export async function moverTarjetaDePatente(tx: DbOrTx, vieja: string, nueva: string): Promise<void> {
  const subs = await tx
    .select({ id: suscripcionesOneclick.id, patente: suscripcionesOneclick.patente, estado: suscripcionesOneclick.estado })
    .from(suscripcionesOneclick)
    .where(inArray(suscripcionesOneclick.patente, [vieja, nueva]));
  const propia = subs.find((s) => s.patente === vieja);
  const otra = subs.find((s) => s.patente === nueva);
  if (!propia || !ESTADOS_TARJETA_VIVA.includes(propia.estado)) return;
  if (otra && ESTADOS_TARJETA_VIVA.includes(otra.estado)) {
    console.error("La tarjeta no siguió el cambio de patente: la nueva ya tiene su propio cobro automático", otra.id);
    return;
  }
  const guardar = (id: string, set: Partial<typeof suscripcionesOneclick.$inferInsert>) =>
    tx.update(suscripcionesOneclick).set({ ...set, actualizadoEn: new Date().toISOString() }).where(eq(suscripcionesOneclick.id, id));
  // Una fila por patente (índice único): la inscripción muerta de la nueva se
  // cambia de lugar con ésta. No se borra, porque se llevaría sus cobros; y si
  // estaba a medio hacer se anula, o al volver de Transbank activaría el cobro
  // en la patente vieja.
  if (otra) await guardar(otra.id, { patente: `cambio-${otra.id}`, estado: "cancelada", tokenInscripcion: null });
  await guardar(propia.id, { patente: nueva });
  if (otra) await guardar(otra.id, { patente: vieja });
}

/** De estas patentes, las que ya están tomadas: por otra ficha (con su id) o
 * por un cobro automático vivo sin ficha ("tarjeta"). Un cambio pendiente hacia
 * una de ellas no se puede aplicar solo, hay que fusionar a mano. */
export async function patentesOcupadas(patentes: string[], db: DbOrTx = getDb()): Promise<Map<string, string>> {
  if (!patentes.length) return new Map();
  const fichas = await db.select({ id: clientes.id, patente: clientes.patente }).from(clientes).where(inArray(clientes.patente, patentes));
  const tarjetas = await db
    .select({ patente: suscripcionesOneclick.patente })
    .from(suscripcionesOneclick)
    .where(and(inArray(suscripcionesOneclick.patente, patentes), inArray(suscripcionesOneclick.estado, ESTADOS_TARJETA_VIVA)));
  return new Map([
    ...tarjetas.map((t): [string, string] => [t.patente, "tarjeta"]),
    ...fichas.flatMap((f): [string, string][] => (f.patente ? [[f.patente, f.id]] : [])),
  ]);
}

// Arma el SET de un UPDATE parcial: reutiliza clienteToRow (mismas
// normalizaciones falsy→null que un guardado completo) sobre la fila
// mezclada, pero solo toma de ahí las columnas que el patch realmente trae —
// el resto de `anterior` está ahí únicamente para que esas normalizaciones
// tengan de dónde leer, no para reescribirse.
function columnasDelPatch(anterior: Cliente, patch: ClientePatch): Record<string, unknown> {
  const fila = clienteToRow({ ...anterior, ...patch } as Cliente) as Record<string, unknown>;
  const set: Record<string, unknown> = {};
  for (const campo of Object.keys(patch)) {
    if (campo === "id") continue;
    set[campo] = fila[campo];
  }
  return set;
}

/** Por qué no se puede borrar esta ficha, o null si se puede. Las ventas
 * cuelgan de la ficha con borrado en cascada (se irían con ella, y con ellas la
 * plata de esos días), y la tarjeta se busca por patente: seguiría cobrando. */
export async function motivoNoBorrarCliente(id: string): Promise<string | null> {
  const db = getDb();
  const [[{ total }], [tarjeta]] = await Promise.all([
    db.select({ total: count() }).from(ventas).where(eq(ventas.clienteId, id)),
    db
      .select({ id: suscripcionesOneclick.id })
      .from(suscripcionesOneclick)
      .innerJoin(clientes, eq(clientes.patente, suscripcionesOneclick.patente))
      .where(and(eq(clientes.id, id), inArray(suscripcionesOneclick.estado, ESTADOS_TARJETA_VIVA)))
      .limit(1),
  ]);
  if (tarjeta) return "Tiene una tarjeta con cobro automático: si se borra la ficha, se le sigue cobrando. Cancela primero el cobro automático.";
  if (total) return `Tiene ${total} ${total === 1 ? "venta registrada" : "ventas registradas"}, que se borrarían con ella. Si la ficha está repetida, usa la opción de fusionar.`;
  return null;
}

export async function deleteClientes(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  try {
    for (const id of ids) {
      const motivo = await motivoNoBorrarCliente(id);
      if (motivo) {
        console.error("Ficha no borrada", id, motivo);
        return false;
      }
    }
    await getDb().delete(clientes).where(inArray(clientes.id, ids));
    return true;
  } catch (error) {
    console.error("Error eliminando clientes", error);
    return false;
  }
}

/**
 * Borra el email de un cliente cuando quedó demostrado que no se le puede
 * escribir (dirección malformada o rechazada de plano por el proveedor, ver
 * ejecutarAccionReglaCorreo). Con el campo vacío, la ficha del operador pasa
 * sola a mostrar el input "Correo electrónico" con su botón Guardar (ver
 * OperadorFoundResult), así que el próximo lavado de ese cliente es la
 * oportunidad de pedirle la dirección buena.
 *
 * La dirección vieja no se pierde: queda en `correos_automaticos.para` (la
 * bandeja de salida, con el correo que se intentó mandar) y en la auditoría
 * que escribe esta misma función — útil porque muchas son la dirección
 * correcta con un error tipográfico obvio, y el operador puede confirmarla en
 * vez de pedirla desde cero.
 */
export async function limpiarEmailCliente(id: string, emailAnterior: string, motivo: string): Promise<boolean> {
  try {
    await getDb().update(clientes).set({ email: null }).where(eq(clientes.id, id));
  } catch (error) {
    console.error("Error borrando el email inválido del cliente", id, error);
    return false;
  }
  // Después de la escritura real y sin await bloqueante sobre su resultado:
  // insertAuditoria ya falla en silencio a propósito (ver su comentario).
  await insertAuditoria([
    {
      tabla: "clientes",
      registroId: id,
      accion: "update",
      datosAnteriores: { email: emailAnterior },
      datosNuevos: { email: null, motivo },
      usuario: "correo-automatico",
    },
  ]);
  return true;
}

// Update puntual (no pasa por el upsert en lote de arriba) para la solicitud
// de cambio de patente diferido — ver solicitarCambioPatente/
// cancelarCambioPatente en @/lib/serverActions/clientes. `patentePendiente: null` limpia
// también la fecha de solicitud (no tiene sentido guardarla sin una patente
// pendiente asociada).
/**
 * Deja registrado que este cliente aceptó pasar del ilimitado viejo al X5, y
 * con eso desbloquea el cobro (ver requiereValidacionX5).
 *
 * Reactiva de paso la suscripción Oneclick que el propio candado había pausado
 * (ver cobrarSuscripcion): el cliente aceptó, así que su renovación automática
 * vuelve a correr sola en el próximo ciclo. Solo toca las pausadas por esta
 * razón — una cancelada por el cliente o una pendiente de inscripción se
 * quedan como están.
 *
 * No pisa una aceptación anterior: `isNull` deja la fecha del primer sí, que es
 * la que sirve como prueba de cuándo consintió.
 */
export async function registrarAceptacionX5(id: string): Promise<boolean> {
  try {
    const db = getDb();
    const [cliente] = await db.select({ patente: clientes.patente }).from(clientes).where(eq(clientes.id, id)).limit(1);
    if (!cliente) return false;
    await db
      .update(clientes)
      .set({ aceptoX5En: new Date().toISOString() })
      .where(and(eq(clientes.id, id), isNull(clientes.aceptoX5En)));
    if (cliente.patente) await despausarValidacionX5(cliente.patente);
    return true;
  } catch (error) {
    console.error("Error registrando la aceptación del paso al X5", id, error);
    return false;
  }
}

/**
 * Devuelve a "activa" la suscripción que el candado del X5 había pausado, sin
 * tocar el consentimiento del cliente. Aparte de registrarAceptacionX5 porque
 * el candado también se levanta por fuera: renovar en el mesón migra al cliente
 * al X5 sin pasar por la aceptación, y ahí la suscripción quedaba pausada para
 * siempre — los tres caminos que cobran exigen "activa"
 * (obtenerSuscripcionOneclickCobrablePorPatente, cobrarOfertaOneclick), así que
 * el botón "pagar con mi tarjeta" de Mi Cuenta moría en "no tiene tarjeta
 * registrada activa". Quien llama tiene que haber verificado que el candado ya
 * no aplica (requiereValidacionX5 falso), o le saca la pausa a quien todavía no
 * acepta.
 *
 * Solo toca las pausadas por esta razón: una cancelada por el cliente o una
 * pendiente de inscripción se quedan como están.
 */
export async function despausarValidacionX5(patente: string): Promise<void> {
  await getDb()
    .update(suscripcionesOneclick)
    .set({ estado: "activa", actualizadoEn: new Date().toISOString() })
    .where(and(eq(suscripcionesOneclick.patente, patente), eq(suscripcionesOneclick.estado, "pausada_validacion_x5")));
}

export async function actualizarPatentePendiente(id: string, patentePendiente: string | null): Promise<boolean> {
  try {
    await getDb()
      .update(clientes)
      .set({
        patentePendiente,
        patentePendienteDesde: patentePendiente ? new Date().toISOString() : null,
      })
      .where(eq(clientes.id, id));
    return true;
  } catch (error) {
    console.error("Error actualizando patente pendiente del cliente", id, error);
    return false;
  }
}

/** ¿Esta cuenta ya aceptó la versión vigente de las políticas? Ver
 * politicasAceptadas en @/db/schema/clientes. */
export async function aceptoPoliticas(email: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ email: politicasAceptadas.email })
    .from(politicasAceptadas)
    .where(and(eq(politicasAceptadas.email, email.toLowerCase()), eq(politicasAceptadas.version, POLITICAS_VERSION)))
    .limit(1);
  return !!row;
}

/** Idempotente: volver a aceptar la misma versión no mueve la fecha original,
 * que es justamente el dato que hay que poder mostrar si alguien reclama. */
export async function registrarAceptacionPoliticas(email: string): Promise<void> {
  await getDb()
    .insert(politicasAceptadas)
    .values({ email: email.toLowerCase(), version: POLITICAS_VERSION })
    .onConflictDoNothing();
}

// Mismo texto para el rechazo por dueño activo en los dos caminos (Mi Cuenta
// y registro nuevo), para no describir la misma regla de dos formas.
export const PATENTE_CON_DUENO_MSG =
  "Esa patente ya está registrada. Si es tuya, contáctanos para vincularla a tu cuenta.";

// Vincula una patente a la cuenta de `email`: la crea de cero (sin plan, igual
// que un alta por WhatsApp — ver nuevoCliente en @/lib/whatsapp/router.ts) si
// no existe todavía, o reclama la fila existente si está huérfana. Con dueño
// activo se rechaza: dejar que cualquiera la sume a su cuenta filtraría su
// historial de compras y su tarjeta guardada a quien solo conoce la patente
// (visible en el auto).
//
// Lo usan los dos caminos por los que un correo se queda con una patente:
// "Agregar vehículo" desde Mi Cuenta (con sesión) y el registro de un cliente
// nuevo desde el login (ver /api/cliente/otp/verificar), que crea su primera
// ficha recién después de verificar el código.
//
// El chequeo de "¿está huérfana?" y la escritura que la reclama corren dentro
// de una sola transacción con un advisory lock por patente (mismo mecanismo
// que cobrarSuscripcion/cobrarOfertaOneclick en @/lib/pagos): sin esto, dos
// cuentas que reclaman la misma patente huérfana casi al mismo tiempo pasaban
// el chequeo antes de que cualquiera terminara de escribir, y las dos
// terminaban con `crearSesionCliente` firmando una cookie válida por 30 días
// sobre el mismo vehículo. El caso de patente nueva (sin fila existente)
// también queda serializado acá: la segunda llamada concurrente espera el
// lock, ve la fila que la primera ya insertó y cae al mismo camino de "ya está
// registrada" en vez de arriesgar el choque de la restricción única de
// `clientes.patente`.
export async function vincularPatenteACuenta(
  patente: string,
  nombre: string,
  email: string,
  creadoPor: string,
  // telefono: celular ya validado (E.164); lo manda el registro de "Soy nuevo",
  // "Agregar vehículo" no lo pide y deja el de la ficha como estaba.
  // alias: ya limpio (limpiarAlias); lo manda "Agregar vehículo".
  { telefono, alias }: { telefono?: string; alias?: string | null } = {}
): Promise<{ ok: true; clienteId: string } | { ok: false; error: string }> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${patente}))`);

    const [existenteRow] = await tx.select().from(clientes).where(eq(clientes.patente, patente)).limit(1);
    const existente = existenteRow ? clienteFromRow(existenteRow) : null;

    // Sin correo vinculado y sin plan vigente: a primera vista nadie tiene esta
    // ficha controlada hoy (p.ej. un alta por WhatsApp que nunca tuvo cuenta, o
    // un vehículo que su dueño anterior sacó de su cuenta con "Quitar de mi
    // cuenta", que solo limpia el email — ver quitar-vehiculo/route.ts). Pero
    // "Quitar de mi cuenta" deja la tarjeta Oneclick intacta a propósito (sigue
    // cobrándose sola), así que sin este chequeo cualquiera que solo conociera
    // la patente podía reclamar la ficha y luego cobrar la tarjeta guardada del
    // dueño anterior vía /cobrar-oferta (cobrarOfertaOneclick busca la
    // suscripción solo por patente) — y de paso heredar su historial de compras
    // (ver `compras` en /api/cliente/mi-cuenta). Por eso además de "sin dueño
    // activo" se exige que no quede ninguna tarjeta viva ni venta asociada:
    // si hay algo de eso, se cae al mismo camino de "contáctanos" que un dueño
    // activo, aunque el email/plan ya no lo delate.
    let huerfana = !!existente && !existente.email && !sigueVigenteHoy(existente.vencimiento);
    if (huerfana && existente) {
      const [tarjetaViva] = await tx
        .select({ id: suscripcionesOneclick.id })
        .from(suscripcionesOneclick)
        .where(and(eq(suscripcionesOneclick.patente, patente), inArray(suscripcionesOneclick.estado, ESTADOS_TARJETA_VIVA)))
        .limit(1);
      const [ventaPrevia] = await tx.select({ id: ventas.id }).from(ventas).where(eq(ventas.clienteId, existente.id)).limit(1);
      huerfana = !tarjetaViva && !ventaPrevia;
    }
    if (existente && !huerfana) {
      return { ok: false as const, error: PATENTE_CON_DUENO_MSG };
    }

    if (existente) {
      await tx
        .update(clientes)
        // El alias se escribe siempre (null si no trae): el que quedó es del
        // dueño anterior de la patente y no le dice nada al nuevo.
        .set({ nombre, email, creadoPor, alias: alias || null, ...(telefono ? { telefono } : {}) })
        .where(eq(clientes.id, existente.id));
      return { ok: true as const, clienteId: existente.id };
    }

    const clienteId = uid();
    await tx.insert(clientes).values({
      id: clienteId,
      nombre,
      patente,
      email,
      ...(telefono ? { telefono } : {}),
      ...(alias ? { alias } : {}),
      plan: "",
      vencimiento: null,
      origen: "LOCAL",
      visitas: 0,
      creadoEn: new Date().toISOString(),
      creadoPor,
    });
    return { ok: true as const, clienteId };
  });
}

/**
 * Fusiona la ficha `viejoId` dentro de `nuevoId` y borra la vieja: el caso de
 * un cambio de patente donde la patente nueva terminó con su propia ficha (el
 * mesón o la web la dieron de alta aparte) en vez de reemplazar la de la
 * ficha original. Todo lo que colgaba de la vieja (ventas, ingresos, citas,
 * correos, WhatsApp, cobro automático, cupones) pasa a la nueva, así el
 * recorrido del cliente queda completo en una sola ficha — y las filas de
 * ventas/ingresos/citas conservan en su columna `patente` la patente con la
 * que se hicieron, que es el rastro del cambio. Sin esto, borrar la ficha
 * vieja se llevaba en cascada sus ventas e ingresos.
 *
 * De la ficha vieja se rescatan los datos de contacto que a la nueva le
 * falten y, si su plan vencía después, el plan completo.
 */
export async function fusionarClientes(
  viejoId: string,
  nuevoId: string,
  usuario = "cambio-de-patente"
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (viejoId === nuevoId) return { ok: false, error: "Es la misma ficha" };
  try {
    return await getDb().transaction(async (tx) => {
      const filas = await tx.select().from(clientes).where(inArray(clientes.id, [viejoId, nuevoId]));
      const viejo = filas.find((f) => f.id === viejoId);
      const nuevo = filas.find((f) => f.id === nuevoId);
      if (!viejo || !nuevo) return { ok: false as const, error: "No se encontró una de las fichas" };

      // Cobro automático: una fila por patente (índice único). La tarjeta de la
      // patente vieja pasa a la nueva, salvo que la nueva ya tenga la suya viva.
      // Una ficha sin patente (comprador de la tienda) no tiene cobro ni cupones.
      const patentes = [viejo.patente, nuevo.patente].filter((p): p is string => !!p);
      const subs = patentes.length
        ? await tx.select().from(suscripcionesOneclick).where(inArray(suscripcionesOneclick.patente, patentes))
        : [];
      const subVieja = subs.find((s) => s.patente === viejo.patente);
      const subNueva = subs.find((s) => s.patente === nuevo.patente);
      if (subVieja && ESTADOS_TARJETA_VIVA.includes(subVieja.estado)) {
        if (!nuevo.patente) {
          return { ok: false as const, error: "La ficha de destino no tiene patente: no puede recibir el cobro automático" };
        }
        if (subNueva && ESTADOS_TARJETA_VIVA.includes(subNueva.estado)) {
          return { ok: false as const, error: "Las dos patentes tienen cobro automático activo: cancela uno antes de fusionar" };
        }
        if (subNueva) await tx.delete(suscripcionesOneclick).where(eq(suscripcionesOneclick.id, subNueva.id));
        await tx
          .update(suscripcionesOneclick)
          .set({ patente: nuevo.patente, clienteId: nuevoId, actualizadoEn: new Date().toISOString() })
          .where(eq(suscripcionesOneclick.id, subVieja.id));
      } else if (subVieja) {
        await tx.update(suscripcionesOneclick).set({ clienteId: nuevoId }).where(eq(suscripcionesOneclick.id, subVieja.id));
      }

      for (const tabla of [ventas, ingresos, citas, correosAutomaticos, disparosReglaCorreo, conversacionesWhatsapp, disparosReglaWhatsapp, opiniones]) {
        await tx.update(tabla).set({ clienteId: nuevoId }).where(eq(tabla.clienteId, viejoId));
      }
      await tx.update(empresas).set({ contactoClienteId: nuevoId }).where(eq(empresas.contactoClienteId, viejoId));
      if (viejo.patente && nuevo.patente) {
        await tx.update(cupones).set({ patenteAsignada: nuevo.patente }).where(eq(cupones.patenteAsignada, viejo.patente));
        // Un descuento para varias patentes nombra la vieja en su lista: se cambia por la nueva.
        await tx
          .update(cupones)
          .set({
            patentesAutorizadas: sql`(select jsonb_agg(case when p = ${viejo.patente} then ${nuevo.patente} else p end) from jsonb_array_elements_text(${cupones.patentesAutorizadas}) as p)`,
          })
          .where(
            and(
              eq(cupones.tipo, "descuento"),
              eq(cupones.usado, false),
              sql`jsonb_exists(${cupones.patentesAutorizadas}, ${viejo.patente})`
            )
          );
      }
      // ponytail: las suscripciones push de la ficha vieja se van en cascada; el
      // navegador del cliente se vuelve a suscribir al entrar a Mi Cuenta.

      const planDelViejo =
        viejo.vencimiento && (!nuevo.vencimiento || new Date(viejo.vencimiento) > new Date(nuevo.vencimiento));
      const set: Partial<typeof clientes.$inferInsert> = {
        telefono: nuevo.telefono || viejo.telefono,
        email: nuevo.email || viejo.email,
        rut: nuevo.rut || viejo.rut,
        vehiculo: nuevo.vehiculo || viejo.vehiculo,
        visitas: nuevo.visitas + viejo.visitas,
        fechaContratacion: nuevo.fechaContratacion ?? viejo.fechaContratacion,
        ...(planDelViejo
          ? {
              plan: viejo.plan,
              vencimiento: viejo.vencimiento,
              ilimitadoHasta: viejo.ilimitadoHasta,
              fechaContratacion: viejo.fechaContratacion,
            }
          : {}),
      };
      await tx.update(clientes).set(set).where(eq(clientes.id, nuevoId));
      await tx.delete(clientes).where(eq(clientes.id, viejoId));
      await insertAuditoria([
        {
          tabla: "clientes",
          registroId: nuevoId,
          usuario,
          accion: "update",
          datosAnteriores: { fusionadoDesde: viejo },
          datosNuevos: { patente: nuevo.patente, patenteAnterior: viejo.patente, ...set },
        },
      ]);
      return { ok: true as const };
    });
  } catch (error) {
    console.error("Error fusionando clientes", viejoId, nuevoId, error);
    return { ok: false, error: "No se pudo fusionar" };
  }
}

/**
 * Si alguna ficha tenía pedido el cambio a `patente` (patentePendiente) y esa
 * patente acaba de nacer como ficha propia `nuevoId`, se funde la vieja en la
 * nueva: el cambio ya ocurrió, así que queda solo la nueva con todo el
 * historial. Se llama después de cada alta de cliente; nunca lanza.
 *
 * Solo si las dos fichas son de la misma persona: mismo correo o mismo
 * teléfono válido — las credenciales del portal y del bot de WhatsApp. Sin
 * esto, cualquiera que comprara en la web (checkout público) la patente que
 * otro pidió se quedaba con su ficha, su tarjeta y sus datos. Si no calzan,
 * queda para el botón de la ficha, que pide el módulo "clientes".
 */
export async function absorberSolicitudCambioPatente(nuevoId: string, patente: string): Promise<void> {
  if (!patente) return; // comprador sin auto: no hay cambio de patente que absorber
  try {
    const [viejo] = await getDb()
      .select()
      .from(clientes)
      .where(and(eq(clientes.patentePendiente, patente), sql`${clientes.id} <> ${nuevoId}`))
      .limit(1);
    if (!viejo) return;
    const [nuevo] = await getDb().select().from(clientes).where(eq(clientes.id, nuevoId)).limit(1);
    if (!nuevo || !mismaPersona(viejo, nuevo)) return;
    const r = await fusionarClientes(viejo.id, nuevoId);
    if (!r.ok) console.error("No se pudo absorber la solicitud de cambio de patente", viejo.id, nuevoId, r.error);
  } catch (error) {
    console.error("Error buscando solicitud de cambio de patente", patente, error);
  }
}
