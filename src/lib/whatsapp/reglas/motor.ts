import "server-only";

import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  clientes,
  cupones as cuponesTabla,
  disparosReglaWhatsapp,
  ingresos as ingresosTabla,
  precios as preciosTabla,
  ventas as ventasTabla,
} from "@/db/schema";
// Import directo a los submódulos de dataAccess (no al barrel @/lib/dataAccess)
// para no crear un ciclo con dataAccess/ventas.ts, que llama a
// evaluarReglasPorVenta (ver @/lib/whatsapp/reglas/disparadores) e importa
// este archivo transitivamente.
import { clienteFromRow } from "@/lib/dataAccess/clientes";
import { getConfig } from "@/lib/dataAccess/config";
import { cuponFromRow, cuponToRow } from "@/lib/dataAccess/cupones";
import { preciosFromRows } from "@/lib/dataAccess/precios";
import { celularDadoDeBaja } from "@/lib/dataAccess/sms";
import { ventaFromRow } from "@/lib/dataAccess/ventas";
import { marcarDisparoReglaWhatsapp, obtenerPlantillaWhatsapp } from "@/lib/dataAccess/whatsapp";
import {
  HORAS_VENTANA_RECOMPRA_PACK,
  KEYS_PROMOS_LAVADOS,
  PROMO_VIP_KEY,
  PLAN_X3,
  aplicarVariables,
  esTicketLibreVip,
  ofertaPromoVip,
  planStatus,
  esEmailEnviable,
  finDelDiaSantiago,
  fmtCaducidad,
  fmtCLP,
  fmtVencimiento,
  generarCodigoCupon,
  lavadosUpgradeDeVenta,
  normPlate,
  pasesRestantes,
  precioLavadoAdicional,
  precioPromoVip,
  ticketsVigentesDePatente,
  uid,
} from "@/lib/helpers";
import { posicionesVariableEnLink, sufijoOrigen } from "@/lib/helpers/utm";
import { envolverCorreoBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { enviarPush } from "@/lib/push/enviar";
import { loteReferido } from "@/lib/referidos";
import { enviarSms } from "@/lib/sms/enviar";
import { conCodigoDescuento } from "@/lib/sms/texto";
import { enviarMensajePlantilla } from "../enviar";
import type { Cliente, Cupon, Ingreso, PlantillaWhatsapp, ReglaWhatsapp, Venta } from "@/types";

export const MS_POR_DIA = 86_400_000;

// Vive en @/lib/helpers/cupones porque el mesón la usa (cuponValeEnSoloTunel).
import { LOTE_CUPON_PRIMER_MES_X3, LOTE_CUPON_PROXIMA_VISITA } from "@/lib/helpers/cupones";
export { LOTE_CUPON_PROXIMA_VISITA };

/** Lote del descuento por días sin venir (tipoEvento "sin_visita"); lo usa
 * también el recordatorio "cupon_por_vencer" para encontrar esos cupones. */
export const LOTE_CUPON_SIN_VISITA = "Vuelve - sin visitas";

/** Lote del descuento por pasar cerca del local con la app (tipoEvento
 * "cerca_local"), separado para medir esa campaña sola. */
export const LOTE_CUPON_CERCA_LOCAL = "App - cerca del local";

export async function buscarCliente(clienteId: string): Promise<Cliente | null> {
  const [row] = await getDb().select().from(clientes).where(eq(clientes.id, clienteId)).limit(1);
  return row ? clienteFromRow(row) : null;
}

// Exportada para que enviarMensajesMasivosWhatsapp (@/lib/whatsapp/masivo,
// Web Settings → Mensajes Únicos) arme las mismas variables que el motor de
// reglas a partir de un Cliente, sin duplicar esta lógica.
// `montoOferta` queda por compatibilidad con plantillas ya escritas antes de
// que existieran `montoDescuento`/`montoAPagar` — con accion="cupon_descuento"
// las tres reciben el mismo cuponValor, pero montoOferta NO se ajusta por
// precioBase cuando el cupón es de porcentaje (a diferencia de
// montoDescuento/montoAPagar), así que las plantillas nuevas deberían preferir
// estas dos: sin ambigüedad sobre si el número que ve el cliente es lo que se
// descuenta o lo que queda por pagar.
// `fechaVencimiento` es SIEMPRE el vencimiento del plan del cliente (o vacío
// si no tiene uno) — no confundir con `fechaVencimientoOferta`, la fecha
// hasta la que vale el descuento/oferta del mensaje mismo (hoy + diasValidez).
// Son conceptos distintos: un cliente sin plan (ej. "clientes sin plan") no
// tiene fechaVencimiento pero sí puede tener una oferta con fecha límite
// propia — usar fechaVencimiento ahí manda un parámetro vacío y la Graph API
// rechaza el envío completo (error 131008/131009).
export function construirVariables(opts: {
  cliente: Cliente;
  monto?: number;
  montoOferta?: number;
  montoDescuento?: number;
  montoAPagar?: number;
  diasValidez?: number;
  patenteAnterior?: string;
  // Precio de reactivación preferencial (ver precioReactivacionVencido en
  // @/lib/helpers/precios) — hoy solo lo pasa procesarVencimientosCorreo para
  // tipoEvento "plan_vencido" (ver @/lib/mailing/reglas/cron), calculado por
  // cliente porque depende de días vencido + visitas del último período. Sin
  // equivalente WhatsApp todavía, pero vive acá para no duplicar el resto del
  // builder si se agrega después.
  precioReactivacion?: number;
  // Precio de renovación anticipada preferencial (ver precioRenovacionLocal en
  // @/lib/helpers/precios) — hoy solo lo pasa procesarVencimientosCorreo para
  // tipoEvento "plan_proximo_vencer" (ver @/lib/mailing/reglas/cron),
  // calculado por cliente y SIEMPRE por el canal Web, porque el correo invita
  // a renovar online: un tramo marcado "Solo Local" no se anuncia por ahí. Va
  // vacío cuando al cliente no le calza ningún tramo (ej. viene mucho) y
  // renovaría al precio normal — para no invitarlo a un "precio preferencial"
  // que no existe está condicionSoloConPromoRenovacion en la regla.
  precioRenovacion?: number;
  // Veces que el cliente pasó por el túnel. Lo pasa procesarVencimientosCorreo
  // (ver @/lib/mailing/reglas/cron): en "plan_vencido" son las del período que
  // se le venció (visitasUltimoPeriodoVencido); en "plan_proximo_vencer" las
  // del ciclo en curso, solo cuando la regla tiene mínimo o máximo de pasadas.
  pasadas?: number;
  // Lo que le costaria HOY el plan que se vende (Plan X5) a ESE cliente, con su
  // precio heredado ya aplicado — ver precioRenovacionATiempo. Existe porque
  // {{precioRenovacion}} no sirve para el correo del fin del ilimitado: ese es
  // el precio de renovar el plan que se esta discontinuando, y ademas sale
  // vacio cuando no hay tramos de renovacion anticipada configurados (hoy no
  // hay ninguno). Lo pasa procesarVencimientosCorreo.
  precioX5?: number;
  // Monto del programa de referidos (ver @/lib/referidos): lo que recibe el
  // amigo y lo que gana quien invita. Lo pasa ejecutarAccionRegla solo si la
  // plantilla lo pide, para no leer la config en cada envío.
  descuentoReferido?: number;
  // Solo "ticket_por_vencer" (ver ./cron): el cupón que está por vencer.
  cupon?: { codigo: string; fechaCaducidad: string };
}): Record<string, string> {
  return {
    nombre: opts.cliente.nombre || "",
    patente: opts.cliente.patente || "",
    // Link de pago del plan con la patente puesta: lo que sirve cuando el
    // cobro automático falló o se cortó (cambiar la tarjeta no cobra solo).
    // El del X3 abre /pagar con el X3 elegido: con el X5 elegido, /inscribir
    // rechaza al que ya tiene la tarjeta con el X3 (uno u otro).
    linkPago: `https://zplash.cl/pagar?item=${opts.cliente.plan === PLAN_X3 ? "plan_x3" : "plan"}${opts.cliente.patente ? `&patente=${encodeURIComponent(opts.cliente.patente)}` : ""}`,
    // Link de la promo del primer mes del Plan X3: abre /pagar con la patente
    // ya buscada y el X3 elegido (ver usePagarForm).
    linkPlanX3: `https://zplash.cl/pagar?item=plan_x3${opts.cliente.patente ? `&patente=${encodeURIComponent(opts.cliente.patente)}` : ""}`,
    plan: opts.cliente.plan || "",
    monto: opts.monto !== undefined ? fmtCLP(opts.monto) : "",
    fechaVencimiento: opts.cliente.vencimiento ? fmtVencimiento(opts.cliente.vencimiento) : "",
    fechaVencimientoOferta: opts.diasValidez !== undefined ? fmtCaducidad(new Date(Date.now() + opts.diasValidez * MS_POR_DIA).toISOString()) : "",
    montoOferta: opts.montoOferta !== undefined ? fmtCLP(opts.montoOferta) : "",
    montoDescuento: opts.montoDescuento !== undefined ? fmtCLP(opts.montoDescuento) : "",
    montoAPagar: opts.montoAPagar !== undefined ? fmtCLP(opts.montoAPagar) : "",
    diasValidez: opts.diasValidez !== undefined ? String(opts.diasValidez) : "",
    patenteAnterior: opts.patenteAnterior || "",
    precioReactivacion: opts.precioReactivacion !== undefined ? fmtCLP(opts.precioReactivacion) : "",
    precioRenovacion: opts.precioRenovacion !== undefined ? fmtCLP(opts.precioRenovacion) : "",
    pasadas: opts.pasadas !== undefined ? String(opts.pasadas) : "",
    precioX5: opts.precioX5 !== undefined ? fmtCLP(opts.precioX5) : "",
    descuentoReferido: opts.descuentoReferido !== undefined ? fmtCLP(opts.descuentoReferido) : "",
    codigoCupon: opts.cupon?.codigo || "",
    fechaVencimientoCupon: opts.cupon ? fmtCaducidad(opts.cupon.fechaCaducidad) : "",
  };
}

// Monto del programa de referidos para la plantilla que lo pide (si no, no se
// lee la config). Lo usan las reglas (ejecutarAccionRegla) y el envío masivo
// (@/lib/whatsapp/masivo), que arman sus variables por separado.
export async function descuentoReferidoSiLoPide(plantilla: PlantillaWhatsapp): Promise<number | undefined> {
  // El texto también cuenta: las reglas por SMS y correo no tienen metaVariables.
  return plantilla.metaVariables?.some((v) => v.toLowerCase() === "descuentoreferido") || plantilla.mensaje.includes("{{descuentoReferido}}")
    ? (await getConfig()).descuentoReferidoValor
    : undefined;
}

// Arma el preview (aplicarVariables sobre plantilla.mensaje, informativo en
// logs si algo falla) y el envío real vía enviarMensajePlantilla, que exige
// metaNombre — sin eso la plantilla sigue siendo solo un borrador de
// contenido (ver comentario en @/db/schema/whatsapp) y no hay a qué template
// aprobado de Meta mandarle el mensaje. Exportada (con `enviadoPor`
// configurable, antes fijo en "regla-whatsapp") para que
// enviarMensajesMasivosWhatsapp (@/lib/whatsapp/masivo) la reutilice sin
// duplicar el manejo de metaVariables/parámetros posicionales, dejando su
// propio remitente en el registro del mensaje.
export async function enviarSegunPlantilla(
  plantilla: PlantillaWhatsapp,
  telefono: string,
  variables: Record<string, string>,
  enviadoPor = "regla-whatsapp"
) {
  if (!plantilla.metaNombre) {
    console.error(`Plantilla WhatsApp "${plantilla.nombre}" no tiene metaNombre configurado (Web Settings → WhatsApp Plantillas); no se puede enviar`);
    return null;
  }
  // metaVariables se guarda en minúsculas (ver auto-rellenado en
  // WebSettingsWhatsappTab), pero las claves de `variables` son camelCase
  // (fechaVencimiento, montoOferta) — match insensible a mayúsculas para que
  // el admin no tenga que escribir el camelCase exacto a mano.
  const porClaveMinuscula = Object.fromEntries(Object.entries(variables).map(([k, v]) => [k.toLowerCase(), v]));
  const parametros = (plantilla.metaVariables || []).map((v) => porClaveMinuscula[v.toLowerCase()] ?? "");
  // El link del template (ej. https://zplash.cl/?ref={{patente}}) ya está
  // aprobado por Meta: la marca de origen para PostHog se cuelga del valor de
  // la variable que lo cierra (ver @/lib/helpers/utm).
  const sufijo = sufijoOrigen({ source: "whatsapp", medium: "plantilla", campaign: plantilla.metaNombre });
  for (const i of posicionesVariableEnLink(plantilla.mensaje, parametros.length)) {
    if (parametros[i]) parametros[i] += sufijo;
  }
  return enviarMensajePlantilla(telefono, plantilla.metaNombre, plantilla.metaIdioma || "es", parametros, enviadoPor);
}

// Batch: una sola consulta de códigos existentes para generar `cantidad`
// códigos únicos de una vez (en vez de una consulta completa a la tabla
// cupones por cada código) — usado tanto por ejecutarAccionRegla (cantidad=1)
// como por enviarMensajesMasivosWhatsapp (@/lib/whatsapp/masivo), que genera
// un cupón por cliente en un solo envío masivo.
export async function generarCodigosCuponUnicos(cantidad: number): Promise<string[]> {
  if (!cantidad) return [];
  const existentes = await getDb().select({ codigo: cuponesTabla.codigo }).from(cuponesTabla);
  const usados = new Set(existentes.map((r) => r.codigo));
  const codigos: string[] = [];
  for (let i = 0; i < cantidad; i++) {
    const codigo = generarCodigoCupon(usados);
    usados.add(codigo);
    codigos.push(codigo);
  }
  return codigos;
}

// Arma un Cupon "descuento" atado a una patente (reconocible sin código al
// volver, ver OperadorFoundResult) — misma forma que arma ejecutarAccionRegla
// para las ReglaWhatsapp, extraída para que enviarMensajesMasivosWhatsapp
// (@/lib/whatsapp/masivo, Web Settings → Mensajes Únicos) pueda generar un
// cupón real por cliente en un envío masivo sin duplicar la forma del objeto.
export function crearCuponDescuento(opts: {
  codigo: string;
  patente: string;
  valor: number;
  esPorcentaje: boolean;
  validezDias: number;
  nombreLote: string;
  creadoPor: string;
  // Solo lo pasa enviarMensajesMasivosWhatsapp (@/lib/whatsapp/masivo), que
  // genera muchos cupones de una vez en un mismo tick de JS: uid() por sí solo
  // ("c" + Date.now() + random 0-999) puede repetirse dentro del mismo
  // milisegundo a este volumen (visto en producción con ~700 cupones de un
  // envío masivo — colisión real, no teórica), y upsertCupones inserta todo el
  // lote en un solo INSERT ... ON CONFLICT DO UPDATE, que Postgres rechaza
  // entero ("cannot affect row a second time") ante el primer id repetido, sin
  // guardar NINGÚN cupón del lote. Con `id` explícito (índice del loop
  // incluido) cada llamada dentro del mismo lote queda garantizada única.
  id?: string;
}): Cupon {
  const ahora = new Date();
  return {
    id: opts.id || uid(),
    codigo: opts.codigo,
    nombreLote: opts.nombreLote,
    valor: opts.valor,
    numeroLote: 1,
    totalLote: 1,
    fechaCaducidad: finDelDiaSantiago(new Date(ahora.getTime() + opts.validezDias * MS_POR_DIA)),
    usado: false,
    creadoEn: ahora.toISOString(),
    creadoPor: opts.creadoPor,
    tipo: "descuento",
    patenteAsignada: opts.patente,
    esPorcentaje: opts.esPorcentaje,
  };
}

// Un cupón por ORIGEN del disparo, no por regla: la regla de SMS y la de
// correo del mismo evento mandan el MISMO código. El id sale del origen y el
// insert no pisa, así que aunque los dos crons tomen uno cada uno a la vez,
// gana el primero y el otro lee ese mismo.
// - "cupon_regalo": código de referido (ver rechazoCodigoReferido en
//   @/lib/referidos), ABIERTO, con lote "Referido - PATENTE": su uso premia a
//   quien lo recibió (cron /api/referidos/premiar).
// - "cupon_abierto": descuento ABIERTO para la próxima visita, lo usa
//   cualquier patente (también el mismo cliente) y no premia a nadie.
// - "cupon_descuento": descuento atado a la patente del cliente (reconocible
//   sin código al volver, ver OperadorFoundResult).
async function cuponDelDisparo(regla: ReglaWhatsapp, disparoId: string, cliente: Cliente): Promise<Cupon | null> {
  const db = getDb();
  const [disparo] = await db
    .select({ origenId: disparosReglaWhatsapp.origenId })
    .from(disparosReglaWhatsapp)
    .where(eq(disparosReglaWhatsapp.id, disparoId))
    .limit(1);
  if (!disparo) return null;

  const abierto = regla.accion !== "cupon_descuento";
  // Promo del primer mes del Plan X3: solo rebaja ese cobro, que es por la
  // web (ver esCuponSoloX3).
  const esPromoX3 = !abierto && (regla.tipoEvento === "fin_pack_x3" || regla.tipoEvento === "habitual_sin_plan");
  const prefijo = regla.accion === "cupon_regalo" ? "regalo" : regla.accion === "cupon_abierto" ? "abierto" : `desc${regla.cuponValor || 0}`;
  const id = `${prefijo}-${disparo.origenId}`;
  const nombreLote =
    regla.accion === "cupon_regalo"
      ? loteReferido(normPlate(cliente.patente))
      : regla.accion === "cupon_abierto"
        ? LOTE_CUPON_PROXIMA_VISITA
        : regla.tipoEvento === "sin_visita"
          ? LOTE_CUPON_SIN_VISITA
          : regla.tipoEvento === "cerca_local"
            ? LOTE_CUPON_CERCA_LOCAL
            : esPromoX3
              ? LOTE_CUPON_PRIMER_MES_X3
              : `WhatsApp - ${regla.nombre}`;
  const [codigo] = await generarCodigosCuponUnicos(1);
  const nuevo: Cupon = {
    ...crearCuponDescuento({
      id,
      codigo,
      patente: cliente.patente,
      valor: regla.cuponValor || 0,
      esPorcentaje: regla.cuponEsPorcentaje || false,
      validezDias: regla.cuponValidezDias ?? (abierto ? 15 : 7),
      nombreLote,
      creadoPor: `regla-whatsapp:${regla.id}`,
    }),
    // Los abiertos van sin patente y sin email a propósito: con email
    // quedarían en la cuenta de quien lo recibió y otro no podría guardarlo
    // en la suya (ver /api/cliente/mi-cuenta/agregar-cupon).
    ...(abierto ? { patenteAsignada: undefined } : {}),
    ...(esPromoX3 ? { canal: "web" as const } : {}),
  };
  await db.insert(cuponesTabla).values(cuponToRow(nuevo)).onConflictDoNothing({ target: cuponesTabla.id });
  const [guardado] = await db.select().from(cuponesTabla).where(eq(cuponesTabla.id, id)).limit(1);
  return guardado ? cuponFromRow(guardado) : null;
}

/** La oferta VIP de este cliente con los mismos filtros del mesón (ver
 * useOperadorFoundResult): VIP prendida (precio > 0), sin plan vigente y
 * ofertaPromoVip sobre los tickets de su patente. `recienUsado` es el canje
 * que disparó la regla, que puede no verse todavía como usado en la base. */
export async function promoVipParaCliente(
  cliente: Cliente,
  recienUsado?: { codigo: string; fecha: string }
): Promise<{ precio: number; vence: string } | undefined> {
  if (planStatus(cliente).cls !== "bad") return undefined;
  const precio = precioPromoVip(preciosFromRows(await getDb().select().from(preciosTabla)));
  if (precio <= 0) return undefined;
  const p = normPlate(cliente.patente);
  const filas = await getDb()
    .select()
    .from(cuponesTabla)
    .where(and(inArray(cuponesTabla.nombreLote, KEYS_PROMOS_LAVADOS), sql`${cuponesTabla.patentesAutorizadas} ? ${p}`));
  const lista = filas
    .map(cuponFromRow)
    .map((c) => (recienUsado && c.codigo === recienUsado.codigo ? { ...c, usado: true, fechaUso: c.fechaUso || recienUsado.fecha } : c));
  const oferta = ofertaPromoVip(lista, p, new Date(), cliente.invitacionVipHasta);
  return oferta ? { precio, vence: oferta.vence } : undefined;
}

const pideVariable = (plantilla: PlantillaWhatsapp, v: string) => plantilla.mensaje.includes(`{{${v}}}`) || !!plantilla.nombre?.includes(`{{${v}}}`);

// Variables que salen de otras tablas: se consultan solo si la plantilla las
// pide, para no leer tickets, ingresos y precios en cada envío.
// - ticketsRestantes / fechaVencimientoTickets / resumenTickets: tickets de packs (Promo 2/4
//   Lavados y sus upgrades) vivos de la patente; `ticketUsado` es el código
//   canjeado en el ingreso que disparó la regla, que puede no estar marcado
//   usado todavía. resumenTicketsSms es resumenTickets sin tildes, para SMS.
// - lavadosRestantes: pasadas que le quedan en el ciclo del plan (ver
//   pasesRestantes); vacío si el plan no tiene tope.
// - precioLavadoAdicional: lo que paga el de plan que ya gastó sus pasadas.
// - precioPromoVip / fechaLimitePromoVip: la oferta del que gastó el último
//   ticket de un pack (ver "ultimo_ticket_pack" y promoVipParaCliente);
//   el límite es el mismo que ve el mesón.
// - codigoTicketLibre: el libre de la última Promo 5 Tickets VIP de la patente,
//   para la confirmación de esa compra.
// - lavadosUpgrade: cuántos lavados suma el upgrade de la venta que disparó la
//   regla ("3" con la Promo 4, "2" con la Promo 2 del lavado con descuento).
//   Sale del MISMO cálculo que cobra el mesón y Mi Cuenta (ver
//   lavadosUpgradeDeVenta), así el texto no promete otro número.
async function variablesCalculadas(
  plantilla: PlantillaWhatsapp,
  cliente: Cliente,
  ticketUsado?: string,
  ventaOrigen?: Venta
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (pideVariable(plantilla, "lavadosUpgrade")) {
    let lavados: number | undefined;
    if (ventaOrigen) {
      const ventasCliente = (await getDb().select().from(ventasTabla).where(eq(ventasTabla.clienteId, cliente.id))).map(ventaFromRow);
      lavados = lavadosUpgradeDeVenta(cliente, ventasCliente, ventaOrigen, (await getConfig()).horasVentanaUpgradePlan);
    }
    out.lavadosUpgrade = lavados === undefined ? "" : String(lavados);
  }
  if (["ticketsRestantes", "fechaVencimientoTickets", "resumenTickets", "resumenTicketsSms"].some((v) => pideVariable(plantilla, v))) {
    const filas = await getDb()
      .select()
      .from(cuponesTabla)
      .where(
        and(
          inArray(cuponesTabla.nombreLote, KEYS_PROMOS_LAVADOS),
          eq(cuponesTabla.usado, false),
          gt(cuponesTabla.fechaCaducidad, new Date().toISOString())
        )
      );
    const tickets = ticketsVigentesDePatente(filas.map(cuponFromRow), cliente.patente).filter((c) => c.codigo !== ticketUsado);
    out.ticketsRestantes = String(tickets.length);
    out.fechaVencimientoTickets = tickets.length ? fmtCaducidad(tickets[0].fechaCaducidad) : "";
    out.resumenTickets = tickets.length
      ? `Te ${tickets.length === 1 ? "queda 1 lavado" : `quedan ${tickets.length} lavados`} de tu pack, válidos hasta el ${out.fechaVencimientoTickets} (incluido).`
      : "Usaste el último lavado de tu pack.";
    out.resumenTicketsSms = tickets.length
      ? `Te ${tickets.length === 1 ? "queda 1 lavado" : `quedan ${tickets.length} lavados`} para ${normPlate(cliente.patente)}, validos hasta el ${out.fechaVencimientoTickets} (incluido). Solo di tu patente en el meson.`
      : "Usaste el ultimo lavado de tu pack.";
  }
  if (pideVariable(plantilla, "lavadosRestantes")) {
    const filas = await getDb()
      .select({ id: ingresosTabla.id, clienteId: ingresosTabla.clienteId, fecha: ingresosTabla.fecha, esGarantia: ingresosTabla.esGarantia, viaCupon: ingresosTabla.viaCupon })
      .from(ingresosTabla)
      .where(eq(ingresosTabla.clienteId, cliente.id));
    const restantes = pasesRestantes(filas as Ingreso[], cliente);
    out.lavadosRestantes = restantes === null ? "" : String(restantes);
  }
  if (pideVariable(plantilla, "precioLavadoAdicional")) {
    out.precioLavadoAdicional = fmtCLP(precioLavadoAdicional(preciosFromRows(await getDb().select().from(preciosTabla))));
  }
  if (["precioPromoVip", "fechaLimitePromoVip"].some((v) => pideVariable(plantilla, v))) {
    const vip = await promoVipParaCliente(cliente, ticketUsado ? { codigo: ticketUsado, fecha: new Date().toISOString() } : undefined);
    out.precioPromoVip = fmtCLP(vip?.precio ?? precioPromoVip(preciosFromRows(await getDb().select().from(preciosTabla))));
    // Con zona explícita: el servidor corre en UTC.
    out.fechaLimitePromoVip = new Date(vip?.vence ?? Date.now() + HORAS_VENTANA_RECOMPRA_PACK * 3600_000).toLocaleString("es-CL", {
      timeZone: "America/Santiago",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (pideVariable(plantilla, "codigoTicketLibre")) {
    const filas = await getDb()
      .select()
      .from(cuponesTabla)
      .where(and(eq(cuponesTabla.nombreLote, PROMO_VIP_KEY), eq(cuponesTabla.patenteAsignada, normPlate(cliente.patente)), eq(cuponesTabla.usado, false)));
    const libre = filas
      .map(cuponFromRow)
      .filter((c) => esTicketLibreVip(c))
      .sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime())[0];
    out.codigoTicketLibre = libre?.codigo ?? "";
  }
  return out;
}

// Ejecuta la acción de una regla ya disparada (fila en disparos_regla_whatsapp
// ya insertada, para idempotencia) contra un cliente concreto: si corresponde
// genera el Cupon "descuento" atado a la patente (reconocible sin código al
// volver, ver OperadorFoundResult) y siempre intenta el envío de WhatsApp.
// `ventaMonto` solo se usa para el placeholder {{monto}} en reglas
// "venta_creada" (ej. "confirmamos tu compra de {{monto}}"); en
// "plan_proximo_vencer" no aplica. `patenteAnterior` solo se usa en
// "cambio_patente" (ver evaluarReglasPorCambioPatente en ./disparadores),
// para el placeholder {{patenteAnterior}}. `cupon` solo lo pasan los avisos
// "ticket_por_vencer" y "cupon_por_vencer" (ver ./cron). `ticketUsado` solo lo
// pasa "ingreso_ticket" (ver variablesCalculadas).
export async function ejecutarAccionRegla(
  regla: ReglaWhatsapp,
  disparoId: string,
  cliente: Cliente,
  ventaMonto?: number,
  patenteAnterior?: string,
  cupon?: { id: string; codigo: string; fechaCaducidad: string },
  ticketUsado?: string,
  // Variables que arma quien dispara y que no salen del cliente (ej.
  // {{linkPago}} con el plan de una inscripción a medias, ver
  // procesarInscripcionesPendientes). Pisan a las calculadas.
  variablesExtra?: Record<string, string>,
  // La Venta que disparó la regla ("venta_creada", de inmediato desde
  // dispararPorVenta o con espera desde procesarDisparosProgramados): la usa
  // {{lavadosUpgrade}} para decir cuántos lavados suma el upgrade de ESE
  // lavado, no de otro más nuevo (ver variablesCalculadas).
  ventaOrigen?: Venta
): Promise<void> {
  // Cliente marcado "no recibe mensajes automáticos" en su ficha (ver
  // sinComunicacionAuto en @/db/schema/clientes). Se corta acá, el único
  // punto por el que pasan TODAS las reglas de WhatsApp (cron, disparadores
  // por venta, por cambio de patente), y no en cada disparador. El disparo
  // queda "error" y no "enviado": la fila ya existe por idempotencia, así que
  // dejarla marcada es justo lo que evita que el cron lo reintente mañana.
  // El SMS mira además el celular: la baja pudo pedirse desde otra ficha suya.
  if (cliente.sinComunicacionAuto || (regla.canal === "sms" && (await celularDadoDeBaja(cliente.telefono)))) {
    await marcarDisparoReglaWhatsapp(disparoId, { estado: "error" });
    return;
  }
  if ((regla.canal === "whatsapp" || regla.canal === "sms") && !cliente.telefono) {
    console.error(`Regla WhatsApp "${regla.nombre}": cliente ${cliente.id} sin teléfono, no se puede enviar`);
    await marcarDisparoReglaWhatsapp(disparoId, { estado: "error" });
    return;
  }
  const plantilla = await obtenerPlantillaWhatsapp(regla.plantillaWhatsappId);
  if (!plantilla) {
    console.error(`Regla WhatsApp "${regla.nombre}": plantilla ${regla.plantillaWhatsappId} no existe`);
    await marcarDisparoReglaWhatsapp(disparoId, { estado: "error" });
    return;
  }
  let cuponId = cupon?.id;
  let montoOferta: number | undefined;
  let diasValidez: number | undefined;
  if (regla.accion !== "mensaje_simple") {
    const nuevo = await cuponDelDisparo(regla, disparoId, cliente);
    if (!nuevo) {
      // Sin código no hay nada que avisar: el mensaje entero es el código.
      await marcarDisparoReglaWhatsapp(disparoId, { estado: "error" });
      return;
    }
    cupon = nuevo;
    cuponId = nuevo.id;
    montoOferta = nuevo.valor;
    diasValidez = regla.cuponValidezDias ?? (regla.accion === "cupon_descuento" ? 7 : 15);
  }

  const descuentoReferido = await descuentoReferidoSiLoPide(plantilla);
  const variables = {
    ...construirVariables({ cliente, monto: ventaMonto, montoOferta, diasValidez, patenteAnterior, descuentoReferido, cupon }),
    ...(await variablesCalculadas(plantilla, cliente, ticketUsado, ventaOrigen)),
    ...variablesExtra,
  };
  // "Te quedan  lavados" no se manda: el plan de este cliente no tiene tope
  // (ilimitado viejo), así que el aviso no le corresponde.
  if (pideVariable(plantilla, "lavadosRestantes") && !variables.lavadosRestantes) {
    await marcarDisparoReglaWhatsapp(disparoId, { estado: "omitido", cuponId });
    return;
  }

  // Push de la app (o del navegador, si lo activó): el nombre de la plantilla
  // es el título, como el asunto del correo. Sin respaldo por otro canal.
  if (regla.canal === "push") {
    const entregado = await enviarPush(cliente.id, {
      title: aplicarVariables(plantilla.nombre, variables),
      body: aplicarVariables(plantilla.mensaje, variables),
      url: "/cliente",
    }).catch((error) => {
      console.error(`Regla "${regla.nombre}" (push): error enviando al cliente ${cliente.id}`, error);
      return false;
    });
    await marcarDisparoReglaWhatsapp(disparoId, { estado: entregado ? "enviado" : "error", cuponId });
    return;
  }

  // SMS y correo mandan el texto de la plantilla tal cual (con sus
  // {{variables}}): no pasan por la aprobación de Meta, así que no necesitan
  // metaNombre ni metaVariables.
  if (regla.canal === "sms" || regla.canal === "correo") {
    const textoPlantilla = aplicarVariables(plantilla.mensaje, variables);
    // SMS con descuento (el que generó esta regla o el aviso de que vence):
    // siempre con su código, aunque la plantilla no lo pida (ver conCodigoDescuento).
    const llevaDescuento = regla.accion !== "mensaje_simple" || regla.tipoEvento === "cupon_por_vencer";
    const texto = regla.canal === "sms" && llevaDescuento ? conCodigoDescuento(textoPlantilla, cupon?.codigo) : textoPlantilla;
    const envio =
      regla.canal === "sms"
        ? await enviarSms({ telefono: cliente.telefono ?? "", texto, campana: `regla:${regla.id}`, clienteId: cliente.id || undefined, enviadoPor: "regla-sms" })
        : esEmailEnviable(cliente.email)
          ? await enviarCorreoTransaccional({ to: cliente.email!.trim(), subject: aplicarVariables(plantilla.nombre, variables), html: envolverCorreoBase(texto, {}), clienteId: cliente.id || undefined })
          : { ok: false, error: "sin correo" };
    if (!envio.ok) console.error(`Regla "${regla.nombre}" (${regla.canal}): no se pudo enviar al cliente ${cliente.id}`, envio.error);
    await marcarDisparoReglaWhatsapp(disparoId, { estado: envio.ok ? "enviado" : "error", cuponId });
    return;
  }

  // Con PUSH_FALLBACK_A_WHATSAPP="true" (opt-in, ver plan de la PWA), si el
  // cliente tiene una suscripción push activa y el envío llega, nos ahorramos
  // el mensaje de plantilla pago; sin la variable (o en "false") el
  // comportamiento queda igual que siempre — push es aditivo, no reemplaza
  // nada hasta que el dueño del negocio confirme que quiere el ahorro real.
  let pushEntregado = false;
  if (process.env.PUSH_FALLBACK_A_WHATSAPP === "true") {
    pushEntregado = await enviarPush(cliente.id, {
      title: regla.nombre,
      body: aplicarVariables(plantilla.mensaje, variables),
      url: "/cliente",
    }).catch((error) => {
      console.error(`Regla WhatsApp "${regla.nombre}": error enviando push`, error);
      return false;
    });
  }

  if (pushEntregado) {
    await marcarDisparoReglaWhatsapp(disparoId, { estado: "enviado", cuponId });
    return;
  }

  const mensaje = await enviarSegunPlantilla(plantilla, cliente.telefono!, variables);
  // `mensaje` siempre existe salvo que falte metaNombre — enviarMensajePlantilla
  // (@/lib/whatsapp/enviar) registra la fila de todos modos aunque la Graph
  // API rechace el envío, con estado "fallido" adentro. Hay que mirar ese
  // estado real, no solo si `mensaje` es truthy.
  await marcarDisparoReglaWhatsapp(disparoId, {
    estado: mensaje?.estado === "enviado" ? "enviado" : "error",
    cuponId,
    mensajeWhatsappId: mensaje?.id,
  });
}
