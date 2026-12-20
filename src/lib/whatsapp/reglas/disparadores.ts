import "server-only";

import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { cupones, disparosReglaWhatsapp, ingresos as ingresosTabla, ventas as ventasTabla } from "@/db/schema";
import { fcmConfigurado } from "@/lib/push/fcm";
import { listarReglasWhatsappActivas, marcarDisparoReglaWhatsapp, registrarDisparoReglaWhatsapp } from "@/lib/dataAccess/whatsapp";
import { getConfig } from "@/lib/dataAccess/config";
import {
  ahoraEnSantiago,
  dentroDeHorarioOperador,
  KEYS_PROMOS_LAVADOS,
  mesKey,
  planStatus,
  TIPOS_VENTA_PLAN,
  uid,
  visitasPeriodoPlan,
} from "@/lib/helpers";
import { buscarCliente, ejecutarAccionRegla, MS_POR_DIA, promoVipParaCliente } from "./motor";
import { lavadosUpgradeVigente } from "./upgradeVigente";
import type { Cliente, Ingreso, ReglaWhatsapp, Venta } from "@/types";

// Desde oct-2026 un lavado pagado con cupón de descuento o con ticket no suma
// a otras promociones: las reglas que regalan un código (de descuento o de
// referido) no salen por él, tenga o no la regla condicionExcluirConCupon.
// Excepción: el descuento abierto de la próxima visita ("cupon_abierto"), que
// por decisión del dueño (24-oct-2026) llega también al que pagó con cupón.
function reglaRegalaCupon(regla: ReglaWhatsapp): boolean {
  return regla.accion !== "mensaje_simple" && regla.accion !== "cupon_abierto";
}

// condicionTipoVenta admite varios tipos separados por "|" (ej. todos los
// packs de lavados en una sola regla).
function coincideTipoVenta(regla: ReglaWhatsapp, tipo: string): boolean {
  if (!regla.condicionTipoVenta) return true;
  return regla.condicionTipoVenta.split("|").some((t) => t.trim() === tipo);
}

function coincideVenta(regla: ReglaWhatsapp, venta: Venta): boolean {
  if (!coincideTipoVenta(regla, venta.tipo)) return false;
  if (regla.condicionPlanes?.length && !regla.condicionPlanes.includes(venta.plan)) return false;
  // Ej. no mandar la oferta "contrata tu plan" de un "Lavado único" a quien
  // ya pagó ese lavado con un cupón de descuento (ver comentario en
  // @/db/schema/whatsapp).
  if ((regla.condicionExcluirConCupon || reglaRegalaCupon(regla)) && venta.viaCupon) return false;
  return true;
}

// La primera venta de plan por Oneclick de una patente que nunca tuvo plan se
// graba igual que siempre ("Renovación automática (Oneclick)" o "Upgrade a
// Plan X5 (Oneclick)", que es lo que cuentan Stats y el Cierre), pero para los
// mensajes es un alta: las reglas la ven como TIPO_ALTA_ONECLICK, así el que
// recién contrata recibe la bienvenida y no el "renovamos tu plan" (decisión
// del dueño, 26-oct-2026). Un cliente de años que pasa de Woo o del mesón a
// Oneclick ya tiene ventas de plan: no es un alta.
export const TIPO_ALTA_ONECLICK = "Alta Oneclick";
const TIPOS_PUEDEN_SER_ALTA = new Set(["Renovación automática (Oneclick)", "Upgrade a Plan X5 (Oneclick)"]);

async function tipoParaReglas(venta: Venta): Promise<string> {
  if (!TIPOS_PUEDEN_SER_ALTA.has(venta.tipo) || !venta.patente) return venta.tipo;
  const [anterior] = await getDb()
    .select({ id: ventasTabla.id })
    .from(ventasTabla)
    .where(and(eq(ventasTabla.patente, venta.patente), inArray(ventasTabla.tipo, [...TIPOS_VENTA_PLAN]), ne(ventasTabla.id, venta.id)))
    .limit(1);
  return anterior ? venta.tipo : TIPO_ALTA_ONECLICK;
}

async function dispararPorVenta(regla: ReglaWhatsapp, venta: Venta): Promise<void> {
  const cliente = await buscarCliente(venta.clienteId);
  const esperaMs = (regla.delayDias || 0) * MS_POR_DIA + (regla.delayMinutos || 0) * 60_000;
  const enviarEn = new Date(Date.now() + esperaMs).toISOString();
  // El insert falla en silencio (retorna null) si esta venta ya disparó esta
  // regla antes (constraint único regla+origen) — necesario porque
  // insertVentas puede, en teoría, llamar esto más de una vez para el mismo
  // lote si el caller reintenta tras un error parcial.
  const disparo = await registrarDisparoReglaWhatsapp({
    id: uid(),
    reglaId: regla.id,
    origenTipo: "venta",
    origenId: venta.id,
    clienteId: venta.clienteId,
    patente: venta.patente,
    estado: "programado",
    enviarEn,
  });
  if (!disparo) return;
  if (esperaMs > 0) return; // el cron lo procesa más adelante (ver procesarPendientesYVencimientos en ./cron)

  if (!cliente) {
    await marcarDisparoReglaWhatsapp(disparo.id, { estado: "error" });
    return;
  }
  // El mismo filtro que corre al llegar la hora en las reglas con espera (ver
  // procesarDisparosProgramados en ./cron).
  if (regla.condicionSoloSiUpgradeDisponible && (await lavadosUpgradeVigente(cliente, venta)) === undefined) {
    await marcarDisparoReglaWhatsapp(disparo.id, { estado: "omitido" });
    return;
  }
  // `venta` al final: la regla sin espera también puede ofrecer el upgrade de
  // ese lavado, y {{lavadosUpgrade}} tiene que salir del mismo cálculo (ver
  // variablesCalculadas en ./motor).
  await ejecutarAccionRegla(regla, disparo.id, cliente, venta.precio, undefined, undefined, undefined, undefined, venta);
}

// Se llama desde dataAccess/ventas.ts::insertVentas justo después del INSERT,
// sin awaitear el resultado (fire-and-forget) — un error acá nunca debe
// tumbar la venta que lo originó. Cubre todas las vías de creación de Venta
// (operador, Webpay, Oneclick, B2B) porque insertVentas es el único choke
// point de ventas realmente nuevas (vs. upsertVentas, usado para ediciones).
export async function evaluarReglasPorVenta(ventasNuevas: Venta[]): Promise<void> {
  if (!ventasNuevas.length) return;
  let reglas: ReglaWhatsapp[];
  try {
    reglas = await listarReglasWhatsappActivas("venta_creada");
  } catch (error) {
    console.error("Error cargando reglas WhatsApp (venta_creada)", error);
    return;
  }
  if (!reglas.length) return;

  for (const venta of ventasNuevas) {
    if (!venta.clienteId) continue; // ventas sin cliente (ej. B2B directo) no tienen a quién escribirle
    let tipo = venta.tipo;
    try {
      tipo = await tipoParaReglas(venta);
    } catch (error) {
      console.error(`Error viendo si la venta ${venta.id} es un alta Oneclick`, error);
    }
    const comoRegla = tipo === venta.tipo ? venta : { ...venta, tipo };
    for (const regla of reglas.filter((r) => coincideVenta(r, comoRegla))) {
      await dispararPorVenta(regla, venta).catch((error) =>
        console.error(`Error disparando regla WhatsApp "${regla.nombre}" para venta ${venta.id}`, error)
      );
    }
  }
}

// "ingreso_ticket": el auto pasó canjeando un ticket de pack. No sale si el
// ticket es de un pack recién comprado (el primero se canjea en la misma
// compra y esa ya tiene su confirmación, ver las reglas "venta_creada" de los
// packs). Si con ese canje gastó el último de un pack, salen en su lugar
// las de "ultimo_ticket_pack" (oferta VIP, ver ofertaPromoVip). El ticket
// libre de una VIP (sin patente) no dispara nada: lo usa otro auto.
const VENTANA_PACK_RECIEN_COMPRADO_MS = 60 * 60_000;

async function dispararPorIngresoTicket(reglasTicket: ReglaWhatsapp[], reglasUltimo: ReglaWhatsapp[], ingreso: Ingreso): Promise<void> {
  if (!ingreso.clienteId || !ingreso.viaCupon || !ingreso.cuponCodigo) return;
  const [ticket] = await getDb().select().from(cupones).where(eq(cupones.codigo, ingreso.cuponCodigo)).limit(1);
  if (!ticket || !KEYS_PROMOS_LAVADOS.includes(ticket.nombreLote) || !ticket.patentesAutorizadas?.length) return;
  if (new Date(ingreso.fecha).getTime() - new Date(ticket.creadoEn).getTime() < VENTANA_PACK_RECIEN_COMPRADO_MS) return;
  const cliente = await buscarCliente(ingreso.clienteId);
  if (!cliente) return;
  // Sin reglas de la VIP activas (o con la VIP apagada), la última pasada
  // recibe el aviso de siempre ("usaste el último lavado de tu pack").
  const ofreceVip =
    reglasUltimo.length > 0 && !!(await promoVipParaCliente(cliente, { codigo: ticket.codigo, fecha: ingreso.fecha }));
  const reglas = ofreceVip ? reglasUltimo : reglasTicket;
  for (const regla of reglas) {
    const disparo = await registrarDisparoReglaWhatsapp({
      id: uid(),
      reglaId: regla.id,
      origenTipo: "ingreso",
      origenId: ingreso.id,
      clienteId: cliente.id,
      patente: ingreso.patente,
      estado: "programado",
      enviarEn: new Date().toISOString(),
    });
    if (!disparo) continue;
    try {
      await ejecutarAccionRegla(regla, disparo.id, cliente, undefined, undefined, undefined, ingreso.cuponCodigo);
    } catch (error) {
      console.error(`Error disparando regla WhatsApp "${regla.nombre}" para ingreso ${ingreso.id}`, error);
      await marcarDisparoReglaWhatsapp(disparo.id, { estado: "error" }).catch(() => {});
    }
  }
}

// Se llama desde dataAccess/ingresos.ts::insertIngresos justo después del
// INSERT, sin awaitear el resultado (fire-and-forget) — mismo patrón que
// evaluarReglasPorVenta. Solo dispara para ingresos de un cliente con plan
// vigente al momento de registrar (planEstadoAlIngreso === "ok"): un ingreso
// "warn"/"bad" (plan por vencer/vencido) o sin clienteId (lavado sin
// registro, canje de cupón) no corresponde a la situación "cliente de plan
// que acaba de usar el servicio" que esta regla busca (ej. pedir reseña de
// Google 5 estrellas). También evalúa "primer_ingreso_mes" (mismo filtro),
// pero con origenId `${clienteId}:${mesKey}` en vez del id del Ingreso, para
// que el unique de disparos_regla_whatsapp bloquee cualquier ingreso
// siguiente del mismo cliente ese mes calendario (ver comentario en
// @/db/schema/whatsapp).
export async function evaluarReglasPorIngreso(ingresosNuevos: Ingreso[]): Promise<void> {
  if (!ingresosNuevos.length) return;
  let reglas: ReglaWhatsapp[];
  let reglasPrimerIngresoMes: ReglaWhatsapp[];
  let reglasTicket: ReglaWhatsapp[];
  let reglasUltimoTicket: ReglaWhatsapp[];
  try {
    [reglas, reglasPrimerIngresoMes, reglasTicket, reglasUltimoTicket] = await Promise.all([
      listarReglasWhatsappActivas("ingreso_plan_registrado"),
      listarReglasWhatsappActivas("primer_ingreso_mes"),
      listarReglasWhatsappActivas("ingreso_ticket"),
      listarReglasWhatsappActivas("ultimo_ticket_pack"),
    ]);
  } catch (error) {
    console.error("Error cargando reglas WhatsApp (ingreso_plan_registrado/primer_ingreso_mes/ingreso_ticket)", error);
    return;
  }
  if (!reglas.length && !reglasPrimerIngresoMes.length && !reglasTicket.length && !reglasUltimoTicket.length) return;

  for (const ingreso of ingresosNuevos) {
    if (reglasTicket.length || reglasUltimoTicket.length) {
      // Un fallo acá no frena las reglas de plan de este ingreso ni de los siguientes.
      await dispararPorIngresoTicket(reglasTicket, reglasUltimoTicket, ingreso).catch((error) =>
        console.error(`Error evaluando reglas ingreso_ticket para ingreso ${ingreso.id}`, error)
      );
    }
    if (!ingreso.clienteId || ingreso.planEstadoAlIngreso !== "ok") continue;
    const cliente = await buscarCliente(ingreso.clienteId);
    if (!cliente || !cliente.plan) continue;
    // Pasadas del ciclo contando esta: se calcula una vez, solo si alguna
    // regla filtra por pasadas (ver condicionPasadasMin/Max).
    let pasadasCiclo: number | undefined;
    const pasadasDelCiclo = async () => {
      if (pasadasCiclo === undefined) {
        const filas = await getDb()
          .select({ id: ingresosTabla.id, clienteId: ingresosTabla.clienteId, fecha: ingresosTabla.fecha, esGarantia: ingresosTabla.esGarantia, viaCupon: ingresosTabla.viaCupon })
          .from(ingresosTabla)
          .where(eq(ingresosTabla.clienteId, cliente.id));
        pasadasCiclo = visitasPeriodoPlan(filas as Ingreso[], cliente);
      }
      return pasadasCiclo;
    };
    for (const regla of reglas) {
      if (regla.condicionPlanes?.length && !regla.condicionPlanes.includes(cliente.plan)) continue;
      // En un Ingreso, viaCupon = entró canjeando un ticket.
      if (ingreso.viaCupon && reglaRegalaCupon(regla)) continue;
      if (regla.condicionPasadasMin != null || regla.condicionPasadasMax != null) {
        // El lavado con ticket no gasta pasada (ver visitasPeriodoPlan): la
        // cuenta no se movió y el aviso saldría repetido.
        if (ingreso.viaCupon) continue;
        const n = await pasadasDelCiclo();
        if (regla.condicionPasadasMin != null && n < regla.condicionPasadasMin) continue;
        if (regla.condicionPasadasMax != null && n > regla.condicionPasadasMax) continue;
      }
      const disparo = await registrarDisparoReglaWhatsapp({
        id: uid(),
        reglaId: regla.id,
        origenTipo: "ingreso",
        origenId: ingreso.id,
        clienteId: cliente.id,
        patente: ingreso.patente,
        estado: "programado",
        enviarEn: new Date().toISOString(),
      });
      if (!disparo) continue; // ya se disparó esta regla para este ingreso
      await ejecutarAccionRegla(regla, disparo.id, cliente).catch((error) =>
        console.error(`Error disparando regla WhatsApp "${regla.nombre}" para ingreso ${ingreso.id}`, error)
      );
    }

    for (const regla of reglasPrimerIngresoMes) {
      if (regla.condicionPlanes?.length && !regla.condicionPlanes.includes(cliente.plan)) continue;
      // Sin disparo registrado: el código sale en la próxima visita del mes
      // que no sea con ticket.
      if (ingreso.viaCupon && reglaRegalaCupon(regla)) continue;
      const disparo = await registrarDisparoReglaWhatsapp({
        id: uid(),
        reglaId: regla.id,
        origenTipo: "ingreso",
        origenId: `${cliente.id}:${mesKey(ingreso.fecha)}`,
        clienteId: cliente.id,
        patente: ingreso.patente,
        estado: "programado",
        enviarEn: new Date().toISOString(),
      });
      if (!disparo) continue; // ya se disparó esta regla para este cliente este mes
      await ejecutarAccionRegla(regla, disparo.id, cliente).catch((error) =>
        console.error(`Error disparando regla WhatsApp "${regla.nombre}" para ingreso ${ingreso.id}`, error)
      );
    }
  }
}

// Llamado por cobrarSuscripcion (@/lib/pagos) cuando un cobro Oneclick queda
// "rechazada" — fire-and-forget, mismo patrón que evaluarReglasPorVenta (un
// error acá nunca debe afectar el resultado del cobro, que ya se resolvió).
// Sin delayDias: siempre inmediato, no hay nada que el cron diario deba
// procesar después para este tipo de evento.
export async function evaluarReglasPorCobroFallido(opts: {
  clienteId: string;
  patente: string;
  buyOrderId: string;
  monto: number;
}): Promise<void> {
  let reglas: ReglaWhatsapp[];
  try {
    reglas = await listarReglasWhatsappActivas("cobro_fallido");
  } catch (error) {
    console.error("Error cargando reglas WhatsApp (cobro_fallido)", error);
    return;
  }
  if (!reglas.length) return;

  const cliente = await buscarCliente(opts.clienteId);
  if (!cliente) return;

  for (const regla of reglas) {
    if (regla.condicionPlanes?.length && (!cliente.plan || !regla.condicionPlanes.includes(cliente.plan))) continue;
    const disparo = await registrarDisparoReglaWhatsapp({
      id: uid(),
      reglaId: regla.id,
      origenTipo: "cobro",
      origenId: opts.buyOrderId,
      clienteId: cliente.id,
      patente: opts.patente,
      estado: "programado",
      enviarEn: new Date().toISOString(),
    });
    if (!disparo) continue; // ya se disparó esta regla para este intento de cobro
    await ejecutarAccionRegla(regla, disparo.id, cliente, opts.monto).catch((error) =>
      console.error(`Error disparando regla WhatsApp "${regla.nombre}" para cobro ${opts.buyOrderId}`, error)
    );
  }
}

// Llamado desde @/lib/serverActions/clientes.ts::upsertClientes y desde
// @/lib/pagos/aplicarPagoAprobado cuando un cambio de patente pendiente
// (solicitado desde el módulo Clientes) se aplica de verdad porque el plan
// renovó a un período nuevo (ver resolverPatentePendiente en @/lib/helpers) —
// fire-and-forget, mismo patrón que evaluarReglasPorCobroFallido. `cliente`
// ya trae la patente NUEVA (post-swap); `patenteAnterior` es la que tenía
// antes, para el placeholder {{patenteAnterior}}.
export async function evaluarReglasPorCambioPatente(cliente: Cliente, patenteAnterior: string): Promise<void> {
  let reglas: ReglaWhatsapp[];
  try {
    reglas = await listarReglasWhatsappActivas("cambio_patente");
  } catch (error) {
    console.error("Error cargando reglas WhatsApp (cambio_patente)", error);
    return;
  }
  if (!reglas.length) return;

  for (const regla of reglas) {
    if (regla.condicionPlanes?.length && (!cliente.plan || !regla.condicionPlanes.includes(cliente.plan))) continue;
    // origenId incluye la patente nueva: si el cliente vuelve a cambiar de
    // patente más adelante, es un origenId distinto y vuelve a ser elegible.
    const disparo = await registrarDisparoReglaWhatsapp({
      id: uid(),
      reglaId: regla.id,
      origenTipo: "cliente",
      origenId: `${cliente.id}:${cliente.patente}`,
      clienteId: cliente.id,
      patente: cliente.patente,
      estado: "programado",
      enviarEn: new Date().toISOString(),
    });
    if (!disparo) continue; // ya se avisó este cambio de patente para este cliente

    await ejecutarAccionRegla(regla, disparo.id, cliente, undefined, patenteAnterior).catch((error) =>
      console.error(`Error disparando regla WhatsApp "${regla.nombre}" para cambio de patente de ${cliente.id}`, error)
    );
  }
}

// "cerca_local": la app nativa avisó que el teléfono entró a la zona del
// local (ver /api/app/geocerca). Recibe los clientes del dispositivo (un
// teléfono puede tener varias patentes). Mismo filtro que "sin_visita": sin
// plan vigente (al de plan no se le ofrecen descuentos, cree que le cortan el
// plan) y N días o más sin venir (reglas con 0 días se ignoran, igual que en
// sin_visita). Si hay varias reglas (ej. 10 y 30 días) sale solo la de umbral
// más alto que cumple. Un descuento por ausencia ENTRE TODAS las reglas
// cerca_local (origenId con la última visita): pasar todos los días frente al
// local no le manda uno cada vez; si vuelve a lavar, la cuenta empieza de
// nuevo. Tampoco sale si ya tiene un descuento vigente sin usar en su patente
// (ej. el de sin_visita): no se apilan. Fuera del horario de atención, o sin
// Firebase configurado, no se manda nada (ni se gasta el disparo).
export async function evaluarReglasCercaLocal(clienteIds: string[]): Promise<number> {
  if (!fcmConfigurado()) return 0;
  if (!dentroDeHorarioOperador(await getConfig(), ahoraEnSantiago())) return 0;
  let reglas: ReglaWhatsapp[];
  try {
    reglas = (await listarReglasWhatsappActivas("cerca_local")).filter((r) => (r.condicionDiasAntesVencimiento ?? 0) > 0);
  } catch (error) {
    console.error("Error cargando reglas (cerca_local)", error);
    return 0;
  }
  if (!reglas.length) return 0;
  const porUmbral = [...reglas].sort((a, b) => (b.condicionDiasAntesVencimiento ?? 0) - (a.condicionDiasAntesVencimiento ?? 0));

  let enviados = 0;
  for (const clienteId of clienteIds) {
    const cliente = await buscarCliente(clienteId);
    if (!cliente?.ultimaVisita) continue;
    if (cliente.vencimiento && planStatus(cliente).label !== "Vencido") continue;
    const diasSinVenir = (Date.now() - new Date(cliente.ultimaVisita).getTime()) / MS_POR_DIA;
    const regla = porUmbral.find((r) => diasSinVenir >= (r.condicionDiasAntesVencimiento ?? 0));
    if (!regla) continue;
    const origenId = `${cliente.id}:${cliente.ultimaVisita}`;
    if (await yaTieneOfertaCercaLocal(origenId, reglas, cliente.patente)) continue;

    const disparo = await registrarDisparoReglaWhatsapp({
      id: uid(),
      reglaId: regla.id,
      origenTipo: "cliente",
      origenId,
      clienteId: cliente.id,
      patente: cliente.patente,
      estado: "programado",
      enviarEn: new Date().toISOString(),
    });
    if (!disparo) continue; // ya se le ofreció en esta ausencia
    try {
      await ejecutarAccionRegla(regla, disparo.id, cliente);
      enviados++;
    } catch (error) {
      console.error(`Error disparando regla "${regla.nombre}" (cerca_local) para ${cliente.id}`, error);
      await marcarDisparoReglaWhatsapp(disparo.id, { estado: "error" }).catch(() => {});
    }
  }
  return enviados;
}

// Ya se le ofreció en esta ausencia (por cualquier regla cerca_local: el
// unique de disparos es por regla) o ya tiene un descuento vigente sin usar
// atado a su patente.
async function yaTieneOfertaCercaLocal(origenId: string, reglas: ReglaWhatsapp[], patente: string): Promise<boolean> {
  const db = getDb();
  const [previo] = await db
    .select({ id: disparosReglaWhatsapp.id })
    .from(disparosReglaWhatsapp)
    .where(and(eq(disparosReglaWhatsapp.origenId, origenId), inArray(disparosReglaWhatsapp.reglaId, reglas.map((r) => r.id))))
    .limit(1);
  if (previo) return true;
  if (!patente) return false;
  const [vigente] = await db
    .select({ id: cupones.id })
    .from(cupones)
    .where(
      and(
        eq(cupones.patenteAsignada, patente),
        eq(cupones.tipo, "descuento"),
        eq(cupones.usado, false),
        gt(cupones.fechaCaducidad, new Date().toISOString())
      )
    )
    .limit(1);
  return !!vigente;
}
