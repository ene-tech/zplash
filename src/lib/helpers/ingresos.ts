import type { Cliente, Ingreso } from "@/types";
import { periodoPlan } from "./clientes";
import { fmtCLP, pasesIncluidos, planVigente, PRECIO_LAVADO_UNICO } from "./precios";
import { ahoraEnSantiago, fmtFecha, fmtHora, sumarMesesFecha, todayStr } from "./fechas";
import { normPlate } from "./validadores";

/** Si el cliente ya registró un ingreso hoy (para limitar a 1 pasada diaria por plan vigente). */
export function yaIngresoHoy(ingresos: Ingreso[], clienteId: string): boolean {
  const hoy = todayStr();
  return ingresos.some((i) => i.clienteId === clienteId && new Date(i.fecha).toDateString() === hoy);
}

/** Si esta patente ya pasó hoy por el túnel, con o sin ficha: un ticket no se
 * canjea el mismo día de otra pasada (oct-2026, regla del dueño — un pack son
 * lavados para días distintos). */
export function patenteYaPasoHoy(ingresos: Ingreso[], patente: string): boolean {
  const p = normPlate(patente);
  const hoy = todayStr();
  return ingresos.some((i) => normPlate(i.patente) === p && new Date(i.fecha).toDateString() === hoy);
}

export const MSG_TICKET_YA_PASO_HOY = "Esta patente ya pasó hoy: los tickets se usan uno por día";

export function ultimoIngresoCliente(ingresos: Ingreso[], clienteId: string): Ingreso | undefined {
  return ingresos
    .filter((i) => i.clienteId === clienteId)
    .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())[0];
}

export const MINUTOS_VENTANA_GARANTIA = 45;

/**
 * El ingreso pagado (o por plan/ticket) que todavía da derecho a garantía:
 * todo auto que pasó por el túnel puede repasar sin cobro hasta 45 minutos
 * después de ese ingreso (regla del dueño, oct-2026; de 1 a 2 horas el
 * 11-nov-2026; de 2 horas a 45 minutos el 1-dic-2026). El plazo corre desde el
 * ingreso original, no desde una garantía: repasar no alarga la ventana.
 */
export function ingresoConGarantia(ingresos: Ingreso[], clienteId: string, ahora: Date = new Date()): Ingreso | undefined {
  const original = ultimoIngresoCliente(
    ingresos.filter((i) => !i.esGarantia),
    clienteId
  );
  if (!original) return undefined;
  const ms = ahora.getTime() - new Date(original.fecha).getTime();
  return ms >= 0 && ms <= MINUTOS_VENTANA_GARANTIA * 60 * 1000 ? original : undefined;
}

/** Hora hasta la que corre la garantía de ese ingreso. */
export function finGarantia(ingreso: Ingreso): Date {
  return new Date(new Date(ingreso.fecha).getTime() + MINUTOS_VENTANA_GARANTIA * 60 * 1000);
}

export type EstadoReingresoPlan = "libre" | "garantia" | "bloqueado" | "sin_pases";

/** Texto legible de horasBloqueoReingresoPlan, ej: 24.5 -> "24:30 horas". */
function fmtHorasBloqueo(horas: number): string {
  const horasEnteras = Math.floor(horas);
  const minutos = Math.round((horas - horasEnteras) * 60);
  if (minutos === 0) return horasEnteras === 1 ? "1 hora" : `${horasEnteras} horas`;
  return `${horasEnteras}:${String(minutos).padStart(2, "0")} horas`;
}

/**
 * Un vehículo con plan solo puede pasar 1 vez cada `horasBloqueo` horas (ver
 * horasBloqueoReingresoPlan en ConfigGlobal, editable en Configuración). La
 * garantía (repasar el mismo lavado sin cobrar de nuevo) solo se puede hacer
 * efectiva hasta 45 minutos después del ingreso anterior; pasado ese plazo y hasta
 * que se cumpla `horasBloqueo`, el reingreso queda bloqueado (ni garantía ni
 * pasada nueva, salvo pagando un lavado único — ver `precioLavadoUnico`).
 */
export function estadoReingresoPlan(
  ingresos: Ingreso[],
  clienteId: string,
  ahora: Date = new Date(),
  horasBloqueo: number = 24.5
): EstadoReingresoPlan {
  const ultimo = ultimoIngresoCliente(ingresos, clienteId);
  if (!ultimo) return "libre";
  const msDesdeUltimo = ahora.getTime() - new Date(ultimo.fecha).getTime();
  if (msDesdeUltimo >= horasBloqueo * 3600 * 1000) return "libre";
  if (ingresoConGarantia(ingresos, clienteId, ahora)) return "garantia";
  return "bloqueado";
}

/** Hora a partir de la cual el vehículo vuelve a poder pasar (último ingreso + horasBloqueo). */
export function proximoIngresoPermitido(ingresos: Ingreso[], clienteId: string, horasBloqueo: number = 24.5): Date | undefined {
  const ultimo = ultimoIngresoCliente(ingresos, clienteId);
  if (!ultimo) return undefined;
  return new Date(new Date(ultimo.fecha).getTime() + horasBloqueo * 3600 * 1000);
}

export function mensajeBloqueoReingreso(ingresos: Ingreso[], clienteId: string, horasBloqueo: number = 24.5): string {
  const proximo = proximoIngresoPermitido(ingresos, clienteId, horasBloqueo);
  const hora = proximo ? fmtHora(proximo.toISOString()) : "";
  return `VEHICULO HIZO USO DEL SERVICIO TUNEL HACE MENOS DE ${fmtHorasBloqueo(horasBloqueo).toUpperCase()}. PUEDE REINGRESAR A PARTIR DE LAS ${hora} HRS.`;
}

/**
 * Pasadas que le quedan al cliente dentro de su ciclo de plan vigente.
 * null = sin tope, que es el caso de todos los que contrataron el plan
 * ilimitado antes del X5 (ver planVigente en ./precios: el nombre del plan que
 * le rige hoy es la marca) y de los que no tienen plan.
 */
export function pasesRestantes(
  ingresos: Ingreso[],
  cliente: Pick<Cliente, "id" | "plan" | "ilimitadoHasta" | "fechaContratacion" | "vencimiento">,
  ahora: Date = ahoraEnSantiago()
): number | null {
  const incluidos = pasesIncluidos(planVigente(cliente));
  if (incluidos === null) return null;
  return Math.max(0, incluidos - visitasPeriodoPlan(ingresos, cliente, ahora));
}

/** Día en que arranca el próximo ciclo del plan (fin del vigente + 1), que es
 * cuando se le reponen las pasadas al cliente con tope. */
export function inicioProximoPeriodoPlan(
  cliente: Pick<Cliente, "fechaContratacion" | "vencimiento">,
  ahora: Date = ahoraEnSantiago()
): Date {
  return periodoPlan(cliente, ahora).fin;
}

export function mensajeSinPases(
  cliente: Pick<Cliente, "plan" | "ilimitadoHasta" | "fechaContratacion" | "vencimiento">,
  ahora: Date = ahoraEnSantiago()
): string {
  const plan = planVigente(cliente);
  const incluidos = pasesIncluidos(plan) ?? 0;
  const proximo = inicioProximoPeriodoPlan(cliente, ahora);
  return `VEHICULO YA USO LAS ${incluidos} PASADAS DE SU ${plan.toUpperCase()} EN ESTE PERIODO. LE TOCAN ${incluidos} NUEVAS EL ${fmtFecha(proximo.toISOString())}.`;
}

/**
 * Cantidad de ingresos del cliente dentro del período de plan vigente (ciclo
 * mensual anclado a fechaContratacion, ver periodoPlan) — no el mes
 * calendario ni el total histórico acumulado en `cliente.visitas`.
 */
export function visitasPeriodoPlan(
  ingresos: Ingreso[],
  cliente: Pick<Cliente, "id" | "fechaContratacion" | "vencimiento">,
  ahora: Date = ahoraEnSantiago()
): number {
  const { inicio, fin } = periodoPlan(cliente, ahora);
  // Ni la garantía (repaso gratis del lavado anterior) ni el lavado que entró
  // con un ticket consumen una pasada del plan: el ticket se pagó aparte o es
  // un regalo (ver @/lib/helpers/fidelidad).
  return ingresos.filter(
    (i) => i.clienteId === cliente.id && !i.esGarantia && !i.viaCupon && new Date(i.fecha) >= inicio && new Date(i.fecha) < fin
  ).length;
}

/**
 * Cantidad de ingresos del cliente durante su último período de plan pagado,
 * es decir el mes que termina en `vencimiento` — a diferencia de
 * visitasPeriodoPlan (que usa `ahora` para ubicar el período vigente), acá el
 * cliente ya está vencido y el período relevante es el último que sí pagó,
 * no uno posterior sin pago. Eje "veces" de la promoción de reactivación de
 * plan vencido (ver precioReactivacionVencido en @/lib/helpers/precios).
 */
export function visitasUltimoPeriodoVencido(ingresos: Ingreso[], cliente: Pick<Cliente, "id" | "vencimiento">): number {
  if (!cliente.vencimiento) return 0;
  const fin = new Date(cliente.vencimiento);
  const inicio = sumarMesesFecha(fin, -1);
  return ingresos.filter((i) => i.clienteId === cliente.id && !i.esGarantia && new Date(i.fecha) >= inicio && new Date(i.fecha) < fin).length;
}

/**
 * Cantidad de ingresos del cliente desde que contrató su plan actual
 * (fechaContratacion), sin acotar al ciclo mensual vigente — a diferencia
 * de visitasPeriodoPlan, que solo cuenta el período vigente. Puede abarcar
 * varias renovaciones, ya que fechaContratacion no se mueve mientras el ciclo
 * siga anclado (ver renovarPlan en @/lib/logic). Sí se mueve cuando el ciclo
 * reinicia —reactivación de un vencido, recontratación por WooCommerce—, y ahí
 * este contador arranca de cero: es la antigüedad del PLAN vigente, no la del
 * cliente. Para esa otra usar `creadoEn`.
 */
export function visitasDesdeContratacion(ingresos: Ingreso[], cliente: Pick<Cliente, "id" | "fechaContratacion">): number {
  if (!cliente.fechaContratacion) return 0;
  const inicio = new Date(cliente.fechaContratacion);
  return ingresos.filter((i) => i.clienteId === cliente.id && new Date(i.fecha) >= inicio).length;
}

/** Cantidad de ingresos del cliente en los últimos 30 días — para clientes sin plan, que no tienen fechaContratacion que anclar. */
export function visitasUltimos30Dias(ingresos: Ingreso[], clienteId: string, ahora: Date = ahoraEnSantiago()): number {
  const inicio = new Date(ahora);
  inicio.setDate(inicio.getDate() - 30);
  return ingresos.filter((i) => i.clienteId === clienteId && new Date(i.fecha) >= inicio).length;
}

export function tipoIngreso(i: Ingreso, opts?: { sinPrecio?: boolean }): { label: string; cls: "ok" | "warn" | "bad" } {
  if (i.glosa) return { label: i.glosa, cls: "ok" };
  if (i.viaCupon) return { label: "Cupón", cls: "warn" };
  if (i.esGarantia) return { label: "Garantía", cls: "warn" };
  if (i.planEstadoAlIngreso === "bad") {
    // El historial ya tiene columna Pagó: un $9.990 fijo al lado la contradice
    // cuando el lavado entró con cupón. El cierre y el Excel de caja siguen
    // con el precio de lista (sinPrecio no viene).
    return { label: opts?.sinPrecio ? "Sin plan" : fmtCLP(PRECIO_LAVADO_UNICO), cls: "bad" };
  }
  return { label: "Ingreso por plan", cls: "ok" };
}

/** Pasada tal como la ve el cliente en el historial de Mi Cuenta. */
export interface PasadaCliente {
  fecha: string;
  patente: string;
  como: string;
  /** Código del ticket con que entró, si fue con ticket. */
  ticket: string | null;
}

// Glosas que el sistema escribe solo y se le pueden mostrar al cliente. Las
// demás son notas del mesón (ej. "cargada a mano") y no salen de la casa.
const GLOSAS_CLIENTE: Record<string, string> = {
  "Servicio de Detailing": "Detailing",
  "Limpieza Completa": "Limpieza completa",
  "Lavado pagado online": "Lavado pagado online",
};

/** Cómo entró cada vez, en palabras para el cliente (no las del mesón: ver tipoIngreso). */
export function pasadaParaCliente(i: Ingreso): PasadaCliente {
  const base = { fecha: i.fecha, patente: i.patente, ticket: null };
  if (i.esGarantia) return { ...base, como: "Garantía" };
  const glosa = i.glosa ? GLOSAS_CLIENTE[i.glosa] : undefined;
  if (glosa) return { ...base, como: glosa };
  if (i.citaId) return { ...base, como: "Detailing" };
  if (i.viaCupon) return { ...base, como: "Con ticket", ticket: i.cuponCodigo || null };
  if (i.planEstadoAlIngreso === "bad") return { ...base, como: "Lavado único" };
  return { ...base, como: "Incluido en tu plan" };
}

/** Las últimas `limite` pasadas de la cuenta, de la más nueva a la más vieja. */
export function pasadasDeLaCuenta(ingresos: Ingreso[], limite: number): PasadaCliente[] {
  return [...ingresos]
    .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
    .slice(0, limite)
    .map(pasadaParaCliente);
}
