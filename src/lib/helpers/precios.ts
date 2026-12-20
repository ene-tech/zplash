import type { CanalPromo, CanalTramoPromo, Cliente, ConfigGlobal, Precios, PreciosTamano, TamanoVehiculo, Venta } from "@/types";
import { diasVencido, planStatus, sigueVigenteHoy } from "./clientes";

/** Plan que se vende hoy: 5 pasadas por túnel dentro del ciclo (ver pasesIncluidos). */
export const PLAN_X5 = "Plan X5";

/** Plan ilimitado, vendido hasta que apareció el X5. Sigue siendo el valor de
 * `clientes.plan` de los 1.072 que lo contrataron antes, y esa string ES la
 * marca de que no tienen tope — por eso no se borra ni de acá ni de la tabla
 * `precios` (ver pasesIncluidos). Un cliente migra al tope recién el día que
 * su `plan` pasa a decir PLAN_X5, no antes. */
export const PLAN_ILIMITADO_LEGACY = "Plan Ilimitado Mensual";

export const PLANES = [PLAN_X5];

/** Plan X3 (nov-2026): igual al X5 pero con PASES_INCLUIDOS_X3 pasadas por
 * ciclo. Se vende SOLO por la web con renovación automática (Oneclick), por
 * eso no está en PLANES — esa lista es la que el mesón y Configuración tratan
 * como "el plan que se vende" (PLANES[0]). Qué plan cobra cada tarjeta lo dice
 * suscripcionesOneclick.plan (null = X5). */
export const PLAN_X3 = "Plan X3";

/** Planes que se pueden contratar con renovación automática en /pagar. */
export const PLANES_ONECLICK = [PLAN_X5, PLAN_X3] as const;
export type PlanOneclick = (typeof PLANES_ONECLICK)[number];

/** Plan que cobra una suscripción Oneclick: la columna `plan` vacía es una
 * suscripción de antes del X3, o sea X5. */
export function planDeSuscripcion(plan: string | null | undefined): PlanOneclick {
  return plan === PLAN_X3 ? PLAN_X3 : PLAN_X5;
}

/**
 * Plan contra el que hay que resolver un PRECIO. El ilimitado viejo ya no se
 * vende ni se renueva: toda renovación, reactivación y contratación escribe
 * PLAN_X5 (ver renovarPlan en @/lib/logic/ingresos y contratarPlan en
 * @/components/operador/usePlanActions), así que lo que se cotiza y se cobra
 * es el X5 aunque el cliente tenga guardado el plan viejo.
 *
 * Sin esto los precios salían de las filas legacy de la tabla `precios`, que
 * Configuración ni siquiera muestra —PlanesSection solo edita `PLANES`— y que
 * quedaron congeladas: "Plan Ilimitado Mensual".normal seguía en $29.990
 * cuando el X5 ya vale $24.990, y el mesón cobraba los $29.990 por venderle
 * un X5.
 *
 * OJO: es solo para precios. Lo que el cliente YA compró se sigue decidiendo
 * con su plan guardado —pasesIncluidos, planVigente, ilimitadoHastaAlRenovar
 * no pasan por acá— para no quitarle el mes sin tope que pagó.
 */
export function planVendible(plan: string | null | undefined): string {
  return !plan || plan === PLAN_ILIMITADO_LEGACY ? PLANES[0] : plan;
}

/** Pasadas por túnel incluidas en el ciclo mensual del plan vigente (las
 * cuenta visitasPeriodoPlan en ./ingresos). */
export const PASES_INCLUIDOS_X5 = 5;
export const PASES_INCLUIDOS_X3 = 3;

/** Pasadas incluidas en el ciclo según el plan del cliente; null = sin tope
 * (PLAN_ILIMITADO_LEGACY y cualquier plan anterior al X5). */
export function pasesIncluidos(plan: string | null | undefined): number | null {
  if (plan === PLAN_X5) return PASES_INCLUIDOS_X5;
  if (plan === PLAN_X3) return PASES_INCLUIDOS_X3;
  return null;
}

/**
 * Plan que le rige HOY al cliente — lo que hay que mirar para el tope de
 * pasadas, no `cliente.plan` a secas.
 *
 * Los dos coinciden salvo en un caso: el cliente del ilimitado viejo que
 * renovó ANTES de vencer. Esa renovación le vende el X5 (ver renovarPlan) pero
 * el mes que ya tenía comprado se lo vendimos sin tope, así que se le respeta
 * como se lo ofrecimos hasta que termine — `ilimitadoHasta`, la fecha de su
 * vencimiento anterior. Recién ahí empieza a regir el X5 que pagó.
 */
export function planVigente(cliente: Pick<Cliente, "plan" | "ilimitadoHasta">): string {
  if (cliente.ilimitadoHasta && sigueVigenteHoy(cliente.ilimitadoHasta)) return PLAN_ILIMITADO_LEGACY;
  return cliente.plan || "";
}

/**
 * `ilimitadoHasta` con el que queda un cliente al que se le renueva el plan
 * hoy (ver planVigente): la fecha del mes sin tope que ya tenía pagado, si
 * venía del ilimitado viejo y renovó antes de vencer. null = queda derecho en
 * el plan que se vende hoy.
 *
 * Renovar de nuevo dentro de ese mes de arrastre NO lo estira: se devuelve el
 * `ilimitadoHasta` que ya tenía, no el vencimiento nuevo — si no, un cliente
 * que renueva temprano todos los meses nunca terminaría de migrar al X5.
 */
export function ilimitadoHastaAlRenovar(cliente: Pick<Cliente, "plan" | "vencimiento" | "ilimitadoHasta">): string | null {
  if (!cliente.plan || planVigente(cliente) === PLAN_X5) return null;
  return cliente.ilimitadoHasta || (sigueVigenteHoy(cliente.vencimiento) ? cliente.vencimiento || null : null);
}

/**
 * ¿A este cliente hay que pedirle que acepte el paso al X5 antes de cobrarle?
 *
 * Mira `plan` a secas y NO planVigente: lo que se pregunta es si el cliente
 * todavía no ha migrado. El que ya pagó el X5 arrastrando su mes sin tope
 * tiene `plan` = PLAN_X5 y planVigente = ilimitado, y a ese ya no hay nada que
 * preguntarle — su próxima renovación no le cambia el producto.
 *
 * Es el único test que deben usar todos los caminos de cobro (mesón, web,
 * Oneclick): mientras devuelva true, ninguno puede escribir PLAN_X5 en este
 * cliente. Ver cobrarSuscripcion, que directamente no le cobra.
 */
// El parámetro va suelto y no como Pick<Cliente>: lo llaman tanto con un
// Cliente (plan?: string) como con una fila cruda de la base (plan: string |
// null), y son tipos distintos para lo mismo.
export function requiereValidacionX5(cliente: { plan?: string | null; aceptoX5En?: string | null }): boolean {
  return cliente.plan === PLAN_ILIMITADO_LEGACY && !cliente.aceptoX5En;
}

/**
 * Regla de sep-2026: el cliente del ilimitado viejo que dejó vencer su plan no
 * lo renueva, contrata el X5 de cero. Su pago arranca un ciclo nuevo HOY en vez
 * de anclarse al aniversario viejo, aunque esté dentro de los días de gracia
 * (caso STDS75: vencido el 8-sep, pagó el 14 y quedó hasta el 7-oct en vez del
 * 13). La usan los caminos que anclan un pago atrasado: renovarPlan (mesón),
 * renovarWeb (usePlanActions) y aplicarPagoAprobado (Mi Cuenta).
 *
 * NO la usan el cron de Oneclick ni el webhook de WooCommerce: ahí la política
 * de rescate le mantiene el ilimitado al que usa poco (ver
 * planTrasRenovacionSinCliente), y reiniciarle el ciclo sin cambiarle el plan
 * no es esta regla.
 */
// Parámetro suelto por lo mismo que requiereValidacionX5: Cliente y fila cruda.
export function ilimitadoVencido(cliente: { plan?: string | null; vencimiento?: string | null }): boolean {
  return cliente.plan === PLAN_ILIMITADO_LEGACY && !sigueVigenteHoy(cliente.vencimiento);
}

/**
 * ¿Este cliente del ilimitado viejo se pasó del tope del X5 en su ciclo?
 * Regla de la política de rescate de ago-2026: al cliente de WooCommerce que
 * usa PASES_INCLUIDOS_X5 pasadas o menos se le mantiene su plan sin tope y se
 * le sigue cobrando allá (ver planResultante en /api/webhooks/woocommerce); al
 * que se pasa se le termina — se le avisa en el momento y se le ofrece el X5
 * para que lo contrate él (ver evaluarReglasCorreoPorTopeIlimitado en
 * @/lib/mailing/reglas/disparadores).
 *
 * Pide el plan al día: al vencido le corresponde la promo de reactivación, no
 * esta. Y mira planVigente y no `plan` a secas, para que incluya también al
 * que arrastra el mes sin tope (ver planVigente arriba).
 */
export function superoTopeIlimitado(
  cliente: Pick<Cliente, "plan" | "ilimitadoHasta" | "vencimiento">,
  pasadasDelCiclo: number
): boolean {
  return (
    planVigente(cliente) === PLAN_ILIMITADO_LEGACY &&
    sigueVigenteHoy(cliente.vencimiento) &&
    pasadasDelCiclo > PASES_INCLUIDOS_X5
  );
}

/**
 * Plan con que queda un cliente al que se le renueva SIN que esté delante
 * (webhook de WooCommerce y cron de cobro Oneclick): al que usó
 * PASES_INCLUIDOS_X5 pasadas o menos en su ciclo se le mantiene el plan que
 * tenía, al que se pasó se le vende el que se vende hoy.
 *
 * Es la política de rescate de ago-2026 que documenta superoTopeIlimitado,
 * puesta donde los dos caminos automáticos la puedan compartir: estaba
 * escrita a mano solo en el webhook, y el cron de Oneclick —que está en la
 * misma situación, nadie delante a quien preguntarle— migraba igual a todo
 * el mundo.
 *
 * NO la usan el mesón ni la web: ahí el cambio de plan se hace con el cliente
 * delante y mirando el precio, así que renovar migra al X5 como siempre.
 *
 * Es un trinquete de una sola vía: una vez que `planActual` dice PLAN_X5,
 * bajar el uso no lo devuelve al ilimitado — el plan viejo ya no se vende.
 */
export function planTrasRenovacionSinCliente(planActual: string | null | undefined, pasadasDelCiclo: number): string {
  return pasadasDelCiclo <= PASES_INCLUIDOS_X5 ? planActual || PLANES[0] : PLANES[0];
}

export const PRECIOS_DEFAULT: Precios = {
  [PLAN_X5]: { normal: 21990, promo: 19990 },
  [PLAN_ILIMITADO_LEGACY]: { normal: 21990, promo: 19990 },
  tapiz: { normal: 39990, promo: 0 },
  alfombra: { normal: 19990, promo: 0 },
  techo: { normal: 19990, promo: 0 },
  motor: { normal: 29990, promo: 0 },
  "chasis-grafitado": { normal: 29990, promo: 0 },
};

/** Precios por tamaño para el Lavado Completo Detailing (id "detailing-mediano",
 * único servicio de esa categoría desde que se fusionaron los 3 SKUs de
 * tamaño — Auto Pequeño/Mediano-SUV-Pickup/Auto XL — en uno solo con precio
 * S/M/L/XL, ver migración 0055). Solo usado como fallback si `precios_tamano`
 * viniera vacío (instalación nueva/sin datos aún). */
export const PRECIOS_TAMANO_DEFAULT: PreciosTamano = {
  "detailing-mediano": { s: 24990, m: 29990, l: 34990, xl: 39990 },
};

/** Precio de un lavado único para clientes sin plan vigente (vencido o sin plan). */
export const PRECIO_LAVADO_UNICO = 9990;

/**
 * Precio del lavado full túnel ADICIONAL: lo que paga un cliente con plan con
 * tope vigente (Plan X5, ver pasesIncluidos) que ya gastó las
 * PASES_INCLUIDOS_X5 pasadas de su ciclo y quiere pasar igual dentro del mes.
 * Más barato que el lavado único de lista (PRECIO_LAVADO_UNICO), que sigue
 * siendo el precio de quien NO tiene plan vigente.
 */
export const PRECIO_LAVADO_ADICIONAL = 3990;

/** Clave usada dentro de Precios para guardar el valor editable del lavado adicional. */
export const LAVADO_ADICIONAL_KEY = "Lavado adicional (con plan vigente)";

/** `Venta.tipo` del lavado que el mesón le cobra a un cliente con plan vigente
 * (el extra cuando ya gastó sus pasadas, o el reingreso pagado dentro de las
 * 24 h). Hasta el 26-oct-2026 se grababa como "Lavado único", y por eso le
 * llegaban los mensajes del cliente sin plan (descuento de próxima visita):
 * ahora es un producto aparte y ninguna regla lo toma salvo que lo nombre. */
export const LAVADO_EXTRA_PLAN_TIPO = "Lavado extra plan";

/** Precio vigente del lavado full túnel adicional, editable por el administrador; si no se ha guardado uno, usa el valor por defecto. */
export function precioLavadoAdicional(precios: Precios): number {
  return (precios[LAVADO_ADICIONAL_KEY] && precios[LAVADO_ADICIONAL_KEY].normal) || PRECIO_LAVADO_ADICIONAL;
}

/** Clave usada dentro de Precios para guardar el valor editable del lavado
 * único PRESENCIAL (módulo Operador, ficha de cliente, ingreso sin registro)
 * — ver LAVADO_UNICO_WEB_KEY para el mismo servicio comprado por /pagar,
 * que es un canal de venta aparte con su propio precio editable. */
export const LAVADO_UNICO_KEY = "Lavado único";

/** Clave usada dentro de Precios para guardar el valor editable del lavado
 * único comprado desde /pagar — separado de LAVADO_UNICO_KEY a propósito
 * (ver PagosWebSection) para poder tener una promoción web distinta a la
 * presencial sin que una afecte a la otra. */
export const LAVADO_UNICO_WEB_KEY = "Lavado único (Web)";

/** `Venta.tipo` con el que queda un "Lavado único" comprado por adelantado
 * desde /pagar (ver retorno/route.ts, que arma el tipo como `${nombre} (Web)`
 * y nombre siempre es "Lavado único" para este ítem del carrito) — mismo
 * string que LAVADO_UNICO_WEB_KEY por coincidencia de nomenclatura, pero es
 * un concepto distinto: esto identifica una Venta ya hecha, no una clave de
 * Precios. */
export const LAVADO_UNICO_WEB_TIPO = `${LAVADO_UNICO_KEY} (Web)`;

/**
 * Venta de "Lavado único (Web)" ya pagada por este cliente pero todavía sin
 * canjear físicamente (ver registrarIngresoLavadoWeb en lib/logic/ingresos) —
 * la más antigua sin canjear, por si compró más de una y no vino a
 * buscarlas todas de una vez.
 */
export function ventaLavadoWebPendiente(ventas: Venta[], clienteId: string): Venta | undefined {
  return ventas
    .filter((v) => v.clienteId === clienteId && v.tipo === LAVADO_UNICO_WEB_TIPO && !v.canjeadaEn)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime())[0];
}

/**
 * Precio del plan para quien contrata con renovación automática (Oneclick
 * Mall) desde /pagar — más barato que pagar un período a la vez con Webpay
 * Plus, para incentivar la renovación automática. Es un canal de venta
 * digital aparte y NO tiene relación con `precioPreferencial`/`promo`, que es
 * el descuento de renovación para un cliente físico atendido en el local.
 */
export const PRECIO_PLAN_ONECLICK_DEFAULT = 19990;

/** Clave usada dentro de Precios para guardar el valor editable del plan con renovación automática. */
export const PLAN_ONECLICK_KEY = `${PLAN_X5} (Renovación Automática)`;

export function precioPlanOneclick(precios: Precios): number {
  return (precios[PLAN_ONECLICK_KEY] && precios[PLAN_ONECLICK_KEY].normal) || PRECIO_PLAN_ONECLICK_DEFAULT;
}

/** Plan X3 con renovación automática: fila editable propia en `precios`
 * (Configuración → Precios de Lavados en Pagina Web), sin fila = el default. */
export const PRECIO_PLAN_X3_ONECLICK_DEFAULT = 14990;
export const PLAN_X3_ONECLICK_KEY = `${PLAN_X3} (Renovación Automática)`;

export function precioPlanX3Oneclick(precios: Precios): number {
  return (precios[PLAN_X3_ONECLICK_KEY] && precios[PLAN_X3_ONECLICK_KEY].normal) || PRECIO_PLAN_X3_ONECLICK_DEFAULT;
}

/**
 * Precio mensual de la renovación automática según el plan con que queda el
 * cliente después de este cobro (ver planTrasRenovacionSinCliente).
 *
 * Al que migra al X5 le toca la fila editable PLAN_ONECLICK_KEY, como siempre.
 * Al que la política de rescate deja en su ilimitado viejo le toca el precio de
 * SU plan: si no le cambiamos el producto, tampoco le cambiamos el precio — se
 * le sigue cobrando lo que venía pagando. precioConHeredado hace el resto, que
 * es el que venía de la migración WooCommerce a 19.990 se quede en 19.990.
 *
 * Sin esto, la única forma de que el rescatado pagara sus 21.990 era subir la
 * fila del X5, que la comparten las 208 suscripciones que cobra el cron: se le
 * habría cambiado el precio a toda la base para arreglar a 17 clientes.
 *
 * El precio del plan viejo NO se lee de `precios` a propósito: esa fila no la
 * mantiene nadie — Configuración solo edita PLANES, loadAll no le mezcla el
 * default, y el bloque DESHACER de scripts/simplificar-planes-sept2026.sql la
 * reinserta en 29.990. O sea puede quedar viva con un valor viejo que ningún
 * operador ve, y esto la mandaría a Transbank: es exactamente el sobrecobro que
 * documenta planVendible ("el mesón cobraba los $29.990 por venderle un X5").
 * Como el punto es cobrarle lo que venía pagando, la constante es más honesta
 * que una fila editable que nadie edita.
 */
export function precioOneclickDelPlan(precios: Precios, plan: string | null | undefined): number {
  if (plan === PLAN_X3) return precioPlanX3Oneclick(precios);
  if (plan !== PLAN_ILIMITADO_LEGACY) return precioPlanOneclick(precios);
  return PRECIOS_DEFAULT[PLAN_ILIMITADO_LEGACY].normal;
}

/**
 * "Solo túnel (sin aspirado)" (oct-2026): un lavado suelto por el túnel, sin
 * el aspirado que incluye el Lavado Full Túnel, más barato que el lavado
 * único. Se vende solo en el mesón. Esta clave es la fila de `precios` y el
 * `Venta.tipo`. Como el lavado único, deja un Ingreso (pasa por el túnel),
 * pero no es upgradable a Promo 4 Lavados (ver esVentaLavadoUnicoUpgradable).
 */
export const SOLO_TUNEL_KEY = "Solo túnel (sin aspirado)";
export const PRECIO_SOLO_TUNEL = 6990;

/** Precio del solo túnel, editable en Configuración → Lavado túnel. Sin fila
 * vale el de siempre; con la fila en $0 queda apagado (mismo criterio que
 * precioUpgradePack). */
export function precioSoloTunel(precios: Precios): number {
  return precios[SOLO_TUNEL_KEY] ? precios[SOLO_TUNEL_KEY].normal : PRECIO_SOLO_TUNEL;
}

/** Precio del uso puntual de la zona de aspirado autoservicio, sin plan ni límite de tiempo. */
export const PRECIO_ZONA_ASPIRADO = 4990;

/** Clave usada dentro de Precios para guardar el valor editable de la zona de aspirado autoservicio. */
export const ZONA_ASPIRADO_KEY = "Uso Zona Aspirado Autoservicio";

/** Precio vigente del uso de la zona de aspirado autoservicio, editable por el administrador; si no se ha guardado uno, usa el valor por defecto. */
export function precioZonaAspirado(precios: Precios): number {
  return (precios[ZONA_ASPIRADO_KEY] && precios[ZONA_ASPIRADO_KEY].normal) || PRECIO_ZONA_ASPIRADO;
}

/**
 * Venta de "Lavado único" (o "Solo túnel", ver SOLO_TUNEL_KEY) pareja de un
 * Ingreso (ver cobrarLavadoUnico en useIngresoActions): ambas filas se crean juntas en el mismo commit, pero
 * sin una FK que las ligue explícitamente — se matchean por mismo cliente y
 * fecha casi idéntica (dentro de `toleranciaMs`, la más cercana si hay más
 * de una candidata). Usada al borrar un Ingreso (ver eliminarIngreso en
 * @/lib/logic) para que borrar el paso por el túnel también borre la venta
 * que lo acompañó: si no, el cliente sigue apareciendo elegible para la
 * upgrade a Promo 4 Lavados (ver ventaUpgradeElegible) por un lavado que,
 * en teoría, nunca ocurrió.
 */
export function ventaLavadoUnicoDeIngreso(
  ventas: Venta[],
  ingreso: { clienteId: string; fecha: string },
  toleranciaMs = 60_000
): Venta | undefined {
  const fechaIngreso = new Date(ingreso.fecha).getTime();
  let mejor: Venta | undefined;
  let mejorDelta = Infinity;
  for (const v of ventas) {
    if (v.clienteId !== ingreso.clienteId || (v.tipo !== LAVADO_UNICO_KEY && v.tipo !== SOLO_TUNEL_KEY && v.tipo !== LAVADO_EXTRA_PLAN_TIPO)) continue;
    const delta = Math.abs(new Date(v.fecha).getTime() - fechaIngreso);
    if (delta <= toleranciaMs && delta < mejorDelta) {
      mejor = v;
      mejorDelta = delta;
    }
  }
  return mejor;
}

/** Texto legible de la ventana del upgrade a Promo 4 Lavados (ver ventaUpgradeElegible), en horas o días si es múltiplo exacto de 24. */
export function fmtHorasVentanaUpgradePlan(horas: number): string {
  if (horas % 24 === 0) {
    const dias = horas / 24;
    return dias === 1 ? "1 día" : `${dias} días`;
  }
  return horas === 1 ? "1 hora" : `${horas} horas`;
}

/** Cantidad mínima de tickets de lavado vendibles online (tarjeta "10 Tickets
 * de Lavado" en Tipo de Lavados) — reemplaza a los 4 tiers fijos de
 * PACKS_EMPRESA (10/20/30/40) que existían cuando este producto vivía en la
 * zona "Venta Empresa", ya retirada. Desde acá el cliente puede comprar
 * cualquier cantidad entera igual o mayor a esta, al mismo precio unitario. */
export const CANTIDAD_MINIMA_TICKETS = 10;

/** Tope superior de una sola compra online de tickets: los 4 tiers fijos que
 * reemplaza esto topaban en 40, pero un cliente de flota legítimo puede
 * necesitar bastante más — este límite existe solo para que una cantidad
 * absurda (typo o intento de abuso, ej. 500.000) no dispare un cobro gigante
 * por Transbank ni un insert masivo de cupones en una sola transacción (ver
 * aplicarPagoPackEmpresa, que genera `cantidad` filas sincrónicamente). */
export const CANTIDAD_MAXIMA_TICKETS = 500;

/** Precio IVA incluido de los `CANTIDAD_MINIMA_TICKETS` tickets base, mientras
 * el administrador no lo edite desde Web Settings. */
export const PRECIO_TICKETS_10_DEFAULT = 79990;

/** Clave usada dentro de Precios para guardar el valor editable del pack base de tickets. */
export const TICKETS_KEY = "Pack Tickets 10";

/** Precio unitario vigente de un ticket de lavado, editable por el administrador vía el precio del pack base; si no se ha guardado uno, cae a PRECIO_TICKETS_10_DEFAULT / CANTIDAD_MINIMA_TICKETS. */
export function precioTicketUnitario(precios: Precios): number {
  // `!= null` (no un simple `||`): un admin que guarda $0 a propósito (ej.
  // una promo puntual) es un valor configurado válido, no "todavía no
  // configuré nada" — con `||` ese 0 se perdía y se cobraba igual el default.
  const configurado = precios[TICKETS_KEY]?.normal;
  const precio10 = configurado != null ? configurado : PRECIO_TICKETS_10_DEFAULT;
  return precio10 / CANTIDAD_MINIMA_TICKETS;
}

/** Precio total por comprar `cantidad` tickets (debe ser un entero entre CANTIDAD_MINIMA_TICKETS y CANTIDAD_MAXIMA_TICKETS, si no retorna 0). */
export function precioTickets(precios: Precios, cantidad: number): number {
  if (!Number.isInteger(cantidad) || cantidad < CANTIDAD_MINIMA_TICKETS || cantidad > CANTIDAD_MAXIMA_TICKETS) return 0;
  return Math.round(precioTicketUnitario(precios) * cantidad);
}

export function fmtCLP(n: number): string {
  return "$" + Math.round(n).toLocaleString("es-CL");
}

export function precioNormal(precios: Precios, plan: string): number {
  return (precios[plan] && precios[plan].normal) || 0;
}

/**
 * Aplica el precio heredado de un cliente (ver `precioPlanHeredado` en
 * db/schema/clientes.ts) sobre el precio de plan que le tocaría hoy: si venía
 * pagando menos que el valor vigente, se le respeta ese valor mientras siga
 * renovando ANTES de que se le venza el plan.
 *
 * Nunca sube el precio: un heredado mayor o igual al vigente se ignora (pasa
 * cuando el precio de lista bajó, o cuando quedó guardado el monto de un pago
 * de más de un mes). Se aplica a cualquier precio de plan del cliente —
 * renovación normal, tramo promocional de la escala, y el cobro mensual de la
 * renovación automática Oneclick (ver cobrarSuscripcion) — para que un mismo
 * cliente no vea un precio distinto según por dónde pague.
 *
 * NO se aplica a una contratación nueva (`plan_nuevo`/contratarPlan) ni a la
 * reactivación de un plan ya vencido: ahí el cliente dejó de renovar a tiempo
 * y entra con el precio vigente o con la promoción de reactivación que
 * corresponda. Quién sigue "a tiempo" lo decide enPlazoDePagoPlan (que además
 * perdona los días de gracia de pago atrasado); esta función solo aplica el
 * número.
 */
export function precioConHeredado(precioVigente: number, cliente: Pick<Cliente, "precioPlanHeredado">): number {
  const heredado = cliente.precioPlanHeredado;
  return heredado != null && heredado > 0 && heredado < precioVigente ? heredado : precioVigente;
}

/**
 * true mientras al cliente le corresponda pagar su plan como una renovación
 * hecha a tiempo: plan todavía vigente, o vencido hace no más de `diasGracia`
 * (ver ConfigGlobal.diasGraciaPagoAtrasado, editable en Configuración → Pago
 * de plan atrasado). Dentro de esa ventana el pago atrasado conserva las dos
 * cosas que el cliente pierde al vencerse: su precio de contratación (ver
 * precioPagoAtrasado) y su fecha de vencimiento original (ver renovarPlan en
 * @/lib/logic), que sigue corriendo desde donde estaba en vez de arrancar de
 * cero hoy. Pasado el plazo entra por el precio vigente, como cualquier
 * reactivación.
 *
 * Un cliente sin plan (`vencimiento` nulo) cuenta como "en plazo": no hay
 * atraso que penalizar, y de todas formas no tiene precio heredado que
 * respetar.
 */
export function enPlazoDePagoPlan(cliente: Pick<Cliente, "vencimiento">, diasGracia: number, ahora?: Date): boolean {
  const dias = diasVencido(cliente, ahora);
  return dias === null || dias <= diasGracia;
}

/**
 * Precio de pagar el plan de una patente, único para la pantalla que lo
 * anuncia y para el endpoint que lo cobra: con el plan vigente es la
 * renovación de siempre (precio normal con su heredado) y con el plan ya
 * vencido manda precioPagoAtrasado — dentro del plazo de gracia el precio que
 * pagaría a tiempo, pasado el plazo el de lista.
 *
 * Existe porque tenerlo calculado en dos lados terminó en lo peor que puede
 * pasar en un checkout: Mi Cuenta le mostraba al cliente vencido el precio
 * preferencial y /api/pagos/webpay/crear le cobraba el de lista. Cualquier
 * superficie nueva que muestre o cobre "renovación" tiene que llamar a esta
 * función y no rearmar el cálculo.
 */
export function precioRenovacionCliente(
  precios: Precios,
  plan: string,
  cliente: Pick<Cliente, "vencimiento" | "precioPlanHeredado">,
  diasGracia: number
): number {
  if (diasVencido(cliente) !== null) return precioPagoAtrasado(precios, plan, cliente, diasGracia);
  // Con plan vigente esto es renovar a tiempo, que vale el preferencial (ver
  // precioRenovacionATiempo) — no el de lista. Una patente sin plan no está
  // renovando nada: ahí se queda en el normal, que es el respaldo defensivo
  // de un "renovacion" pedido sobre alguien que en realidad tiene que
  // contratar (ver precioContratacion).
  return cliente.vencimiento
    ? precioRenovacionATiempo(precios, plan, cliente)
    : precioConHeredado(precioNormal(precios, planVendible(plan)), cliente);
}

/**
 * Precio de pagar un plan YA VENCIDO: dentro del plazo de gracia (ver
 * enPlazoDePagoPlan) es lo mismo que le habría costado renovar a tiempo — el
 * precio preferencial cargado del plan (Precios[plan].promo, que es lo que
 * efectivamente paga hoy quien renueva; el `normal` funciona como precio de
 * lista) con su precio heredado respetado. Pasado el plazo paga el normal:
 * ahí sí perdió el precio de cliente al día.
 *
 * A propósito NO usa los tramos de renovación anticipada (ver
 * precioRenovacionLocal): esos premian pagar ANTES de que venza, y este
 * cliente ya pagó tarde — se le respeta su precio de siempre, no se le regala
 * además el descuento por anticiparse.
 */
export function precioPagoAtrasado(
  precios: Precios,
  plan: string,
  cliente: Pick<Cliente, "vencimiento" | "precioPlanHeredado">,
  diasGracia: number
): number {
  if (!enPlazoDePagoPlan(cliente, diasGracia)) return precioNormal(precios, planVendible(plan));
  return precioRenovacionATiempo(precios, plan, cliente);
}

/**
 * Lo que paga por renovar quien llega a tiempo: el precio preferencial del
 * plan (Precios[plan].promo, el mismo respaldo que usa precioRenovacionLocal
 * cuando el canal no tiene tramos cargados), con su precio heredado
 * respetado.
 *
 * El `normal` NO es este precio: es el de lista, y lo paga solo quien perdió
 * el plazo — el vencido fuera de los días de gracia (precioPagoAtrasado) y el
 * que vuelve a contratar después de dejarlo vencer (precioContratacion). Que
 * "renovar a tiempo" se calculara con el normal en unos lados y con el
 * preferencial en otros hacía que pagar tarde saliera MÁS BARATO que pagar
 * antes de vencer, y que Mi Cuenta le anunciara al cliente un precio de
 * renovación que no era el que después se le cobraba.
 */
export function precioRenovacionATiempo(
  precios: Precios,
  plan: string,
  cliente: Pick<Cliente, "precioPlanHeredado">
): number {
  const p = planVendible(plan);
  return precioConHeredado(precioPreferencial(precios, p) || precioNormal(precios, p), cliente);
}

export function precioPreferencial(precios: Precios, plan: string): number {
  return (precios[plan] && precios[plan].promo) || 0;
}

/** Clave dentro de Precios del valor de la PRIMERA contratación de un plan
 * (ver precioContratacion) — una fila más de `precios`, igual que
 * PLAN_ONECLICK_KEY, no una columna nueva. */
export const keyPrimeraContratacion = (plan: string) => `${plan} (1ra contratación)`;

/**
 * Precio de contratar un plan (venta "Plan nuevo" en el local, tipo
 * "plan_nuevo" en la web): el valor de 1ra contratación cuando el cliente
 * nunca tuvo plan — `vencimiento` nulo, incluida la patente que todavía no
 * existe en la base (`cliente` sin pasar) — y el precio normal para el que
 * vuelve después de dejar vencer el suyo: ese ya no es un cliente nuevo y
 * tiene su propia promoción de reactivación (ver precioReactivacionVencido).
 *
 * Sin valor de 1ra contratación cargado ($0) cae al precio normal, que es el
 * comportamiento previo a que este precio existiera. Es solo el precio de
 * entrada: la renovación siguiente vale el normal, porque contratar no
 * escribe `precioPlanHeredado` (ver precioConHeredado).
 */
export function precioContratacion(precios: Precios, plan: string, cliente?: Pick<Cliente, "vencimiento"> | null): number {
  const p = planVendible(plan);
  const primera = precios[keyPrimeraContratacion(p)]?.normal || 0;
  return !cliente?.vencimiento && primera > 0 ? primera : precioNormal(precios, p);
}

/**
 * Precio de renovación preferencial anticipada (plan todavía vigente) para un
 * cliente, según cuántas veces pasó durante su período de plan vigente (ver
 * tramosRenovacionLocal en ConfigGlobal y visitasPeriodoPlan en
 * helpers/ingresos — NO el total histórico de Cliente.visitas): busca el
 * tramo cuyo rango [visitasMin, visitasMax] contiene `visitasPeriodo`
 * (evaluando los tramos ordenados de menor a mayor visitasMin, para que el
 * resultado sea determinístico aunque el admin los haya guardado en otro
 * orden).
 *
 * `canal` es el canal QUE PREGUNTA ("LOCAL" = módulo Operador, "WEB" = Mi
 * Cuenta / pagar): solo califican los tramos de ese canal o sin restricción
 * ("AMBOS", también los guardados antes de que existiera el campo) — así se
 * puede invitar a renovar online a un precio que el operador no puede cobrar
 * en el local. Ante rangos que se pisan gana el tramo del canal específico
 * por sobre el "AMBOS", igual que en precioReactivacionVencido.
 *
 * `undefined` = no corresponde ofrecer promoción, el cliente renueva al precio
 * normal: es lo que deja fuera al que viene mucho (queda sobre el visitasMax
 * del último tramo). El precio preferencial general (Precios[plan].promo)
 * sigue siendo el respaldo SOLO cuando ese canal no tiene ningún tramo
 * configurado, que es el comportamiento previo a que existiera la escala.
 */
function tramosRenovacionLocalPorCanal(config: ConfigGlobal, plan: string, canal: CanalPromo) {
  // Mismo fallback que precioReactivacionVencido: un plan sin escala propia
  // usa la del plan que se vende hoy. El cliente del ilimitado legacy renueva
  // hacia el X5 (ver planVendible), así que le corresponde la escala del
  // producto que está comprando — antes su `plan` no matcheaba ninguna clave
  // de tramosRenovacionLocal (guardados bajo "Plan X5") y se quedaba sin
  // ninguna promoción por tramos, ni en el mesón ni en la web.
  return (config.tramosRenovacionLocal[plan] || config.tramosRenovacionLocal[planVendible(plan)] || [])
    .filter((t) => canalTramo(t) === "AMBOS" || canalTramo(t) === canal)
    .sort((a, b) => a.visitasMin - b.visitasMin || Number(canalTramo(a) === "AMBOS") - Number(canalTramo(b) === "AMBOS"));
}

export function precioRenovacionLocal(
  config: ConfigGlobal,
  precios: Precios,
  plan: string,
  visitasPeriodo: number,
  canal: CanalPromo
): number | undefined {
  const tramos = tramosRenovacionLocalPorCanal(config, plan, canal);
  // Mismo respaldo que precioRenovacionATiempo: si el preferencial quedó sin
  // cargar cae al normal. Un promo guardado en $0 es "todavía no lo
  // configuré", no "renovación gratis" — Configuración guarda
  // `Number(promoVals[p]) || 0` (ver PlanesSection), y devolver ese 0 hacía
  // que el mesón entrara por la rama de promoción con pPromo = 0, donde
  // pedirPago(0) omite el modal de pago y regalaba el plan.
  const p = planVendible(plan);
  if (!tramos.length) return precioPreferencial(precios, p) || precioNormal(precios, p);
  const match = tramos.find((t) => visitasPeriodo >= t.visitasMin && (t.visitasMax === null || visitasPeriodo <= t.visitasMax));
  return match?.precio;
}

/**
 * true solo cuando un tramo real de la escala de renovación anticipada calza
 * para este cliente y canal — a diferencia de `precioRenovacionLocal`, NO
 * cuenta como "promoción vigente" el respaldo al precio preferencial general
 * (Precios[plan].promo) que se usa cuando el canal todavía no tiene ningún
 * tramo configurado: eso no es una promoción real por tramos, es que la
 * escala no se ha cargado. Usado por condicionSoloConPromoRenovacion (ver
 * @/lib/mailing/reglas/cron) para no invitar con "precio preferencial" a
 * quien en realidad no tiene ningún tramo vigente.
 */
export function tramoRenovacionVigente(config: ConfigGlobal, plan: string, visitasPeriodo: number, canal: CanalPromo): boolean {
  return tramosRenovacionLocalPorCanal(config, plan, canal).some(
    (t) => visitasPeriodo >= t.visitasMin && (t.visitasMax === null || visitasPeriodo <= t.visitasMax)
  );
}

/**
 * Precio de reactivación preferencial para un cliente (Local o Web) con el
 * plan vencido hace poco (ver tramosReactivacionVencido en ConfigGlobal): busca el
 * tramo cuyos rangos [diasVencidoMin, diasVencidoMax] y [visitasMin,
 * visitasMax] contienen `diasVencido`/`visitas` respectivamente (tramos
 * ordenados por diasVencidoMin y luego visitasMin para un resultado
 * determinístico). A diferencia de precioRenovacionLocal, si ningún tramo
 * calza no hay precio de respaldo: `undefined` significa que no corresponde
 * ofrecer la promoción.
 *
 * `canal` es el canal QUE PREGUNTA ("LOCAL" = módulo Operador, "WEB" = Mi
 * Cuenta / pagar): solo califican los tramos de ese canal o sin restricción
 * ("AMBOS", también los guardados antes de que existiera el campo). Así una
 * promoción marcada "WEB" no se puede cobrar en el local — el Operador igual
 * la ve, consultando aparte por el canal Web, para poder mencionársela al
 * cliente (ver useOperadorFoundResult). Ante rangos que se pisan gana el
 * tramo del canal específico por sobre el "AMBOS", para que una promo
 * dirigida a un canal le pueda mejorar el precio general.
 *
 * Un plan sin escala propia usa la del plan que se vende hoy (PLAN_X5):
 * reactivar NO devuelve al cliente a su plan viejo, lo deja en el X5 (ver
 * renovarPlan en @/lib/logic/ingresos, donde toda renovación escribe
 * PLAN_X5), así que la promoción que le corresponde es la del producto que
 * está comprando. Sin esto los clientes del ilimitado legacy no calzaban con
 * ningún tramo —su `plan` dice "Plan Ilimitado Mensual" y los tramos están
 * guardados bajo "Plan X5"— y se quedaban sin oferta de reactivación en Mi
 * Cuenta, en el mesón y en los correos de plan vencido. La clave por plan se
 * mantiene para que el admin pueda darle una escala distinta a un plan
 * puntual.
 */
export function precioReactivacionVencido(
  config: ConfigGlobal,
  plan: string,
  diasVencido: number,
  visitas: number,
  canal: CanalPromo
): number | undefined {
  const tramos = [...(config.tramosReactivacionVencido[plan] || config.tramosReactivacionVencido[planVendible(plan)] || [])].sort(
    (a, b) =>
      a.diasVencidoMin - b.diasVencidoMin ||
      a.visitasMin - b.visitasMin ||
      Number(canalTramo(a) === "AMBOS") - Number(canalTramo(b) === "AMBOS")
  );
  const match = tramos.find(
    (t) =>
      (canalTramo(t) === "AMBOS" || canalTramo(t) === canal) &&
      diasVencido >= t.diasVencidoMin &&
      (t.diasVencidoMax === null || diasVencido <= t.diasVencidoMax) &&
      visitas >= t.visitasMin &&
      (t.visitasMax === null || visitas <= t.visitasMax)
  );
  return match?.precio;
}

/** Canal habilitado en un tramo, con el default de los tramos guardados antes de que el campo existiera. */
export function canalTramo(tramo: { canal?: CanalTramoPromo }): CanalTramoPromo {
  return tramo.canal ?? "AMBOS";
}

/** Precio vigente del lavado único PRESENCIAL, editable por el administrador; si no se ha guardado uno, usa el valor por defecto. */
export function precioLavadoUnico(precios: Precios): number {
  return (precios[LAVADO_UNICO_KEY] && precios[LAVADO_UNICO_KEY].normal) || PRECIO_LAVADO_UNICO;
}

/** Precio vigente del lavado único comprado desde /pagar (canal Web), editable
 * aparte del presencial; si no se ha guardado uno, usa el mismo valor por
 * defecto que el presencial. */
export function precioLavadoUnicoWeb(precios: Precios): number {
  return (precios[LAVADO_UNICO_WEB_KEY] && precios[LAVADO_UNICO_WEB_KEY].normal) || PRECIO_LAVADO_UNICO;
}

/**
 * Promo "2 lavados": LAVADOS_PROMO_2_LAVADOS lavados full túnel prepagados
 * para UN auto, a usar dentro de DIAS_PROMO_2_LAVADOS días. No es un plan
 * (no toca `clientes.plan`/vencimiento ni entra en Oneclick ni en las reglas
 * de vencido): son 2 tickets "vale" atados a la patente, los mismos que un
 * Pack de Tickets (ver cuponesPromo2Lavados en ./cupones), que se canjean en
 * el túnel uno por pasada. Se vende en el mesón y en /pagar con el mismo
 * precio. Esta clave es también el `Venta.tipo` del mesón; la web queda como
 * `${PROMO_2_LAVADOS_KEY} (Web)` (ver retorno de Webpay).
 */
export const PROMO_2_LAVADOS_KEY = "Promo 2 Lavados";
export const LAVADOS_PROMO_2_LAVADOS = 2;
export const DIAS_PROMO_2_LAVADOS = 30;
/** Hermana de la Promo 2 Lavados (oct-2026): 4 tickets para un auto en 30
 * días (eran 5 hasta el 7-oct-2026, y la clave se llamaba "Promo 5 Lavados"
 * hasta el 9-oct-2026: ventas, tickets y la fila de `precios` se renombraron
 * con SQL; el id `promo_5_lavados` sigue igual porque va en links de /pagar).
 * Compra única para quien no quiere un plan — por eso NO toca plan ni
 * vencimiento ni entra en los avisos de vencido: son tickets, igual que la de 2. */
export const PROMO_5_LAVADOS_KEY = "Promo 4 Lavados";

/** Los packs de lavados prepagados para un auto, por el id que usan /pagar
 * (`?item=`), webpay/crear y el mesón. `key` es a la vez la fila de `precios`,
 * el `Venta.tipo` del mesón (la web le suma " (Web)") y el `nombreLote` de sus
 * tickets. */
export const PROMOS_LAVADOS = {
  promo_2_lavados: { key: PROMO_2_LAVADOS_KEY, lavados: LAVADOS_PROMO_2_LAVADOS, dias: DIAS_PROMO_2_LAVADOS },
  promo_5_lavados: { key: PROMO_5_LAVADOS_KEY, lavados: 4, dias: 30 },
} as const;
export type IdPromoLavados = keyof typeof PROMOS_LAVADOS;
export type PromoLavados = (typeof PROMOS_LAVADOS)[IdPromoLavados];
export const IDS_PROMOS_LAVADOS = Object.keys(PROMOS_LAVADOS) as IdPromoLavados[];
/**
 * Promo 5 Tickets VIP (oct-2026): la recompra del que gastó el último ticket
 * de un pack (de 2 o de 4 desde el 27-oct-2026, ver ventanaRecompraPack). Por el
 * precio se lleva TICKETS_VIP_PATENTE tickets para su patente más 1 libre, un
 * código que sirve para cualquier auto (ver esTicketLibreVip). No es el
 * Plan X5: son tickets, sin renovación. Solo mesón, y solo dentro de
 * HORAS_VENTANA_RECOMPRA_PACK desde ese último ticket (ver ofertaPromoVip). Esta
 * clave es la fila de `precios`, el `Venta.tipo` y el `nombreLote` de los 5.
 */
export const PROMO_VIP_KEY = "Promo 5 Tickets VIP";
export const PRECIO_PROMO_VIP = 19990;
export const TICKETS_VIP_PATENTE = 4;
export const DIAS_PROMO_VIP = 30;
/** Horas que tiene para comprar la VIP o la Promo 2 Tickets 15 Días desde que
 * gastó el último ticket de su pack (eran 120 para la VIP hasta el 27-oct-2026). */
export const HORAS_VENTANA_RECOMPRA_PACK = 48;

/** Sin fila vale el de siempre; con la fila en $0 queda apagada. */
export function precioPromoVip(precios: Precios): number {
  return precios[PROMO_VIP_KEY] ? precios[PROMO_VIP_KEY].normal : PRECIO_PROMO_VIP;
}

/**
 * Promo 2 Tickets 15 Días (27-oct-2026): la otra recompra del que gastó el
 * último ticket de un pack, junto a la VIP. Por el precio se lleva 2 tickets
 * para su patente que vencen DIAS_PROMO_RECOMPRA_2 días después de la compra.
 * Solo mesón, misma ventana que la VIP (ver ventanaRecompraPack). Esta clave es
 * la fila de `precios`, el `Venta.tipo` y el `nombreLote` de los 2.
 */
export const PROMO_RECOMPRA_2_KEY = "Promo 2 Tickets 15 Días";
export const PRECIO_PROMO_RECOMPRA_2 = 9990;
export const DIAS_PROMO_RECOMPRA_2 = 15;
export const PACK_RECOMPRA_2 = { key: PROMO_RECOMPRA_2_KEY, lavados: 2, dias: DIAS_PROMO_RECOMPRA_2 } as const;

/** Sin fila vale el de siempre; con la fila en $0 queda apagada. */
export function precioPromoRecompra2(precios: Precios): number {
  return precios[PROMO_RECOMPRA_2_KEY] ? precios[PROMO_RECOMPRA_2_KEY].normal : PRECIO_PROMO_RECOMPRA_2;
}

/** Los `nombreLote` de todos los packs: para encontrar sus tickets por patente. */
export const KEYS_PROMOS_LAVADOS: string[] = [
  ...IDS_PROMOS_LAVADOS.map((id) => PROMOS_LAVADOS[id].key),
  PROMO_VIP_KEY,
  PROMO_RECOMPRA_2_KEY,
];
export const esIdPromoLavados = (v: unknown): v is IdPromoLavados => typeof v === "string" && Object.hasOwn(PROMOS_LAVADOS, v);

/** Precio de un pack, editable en Configuración → "Lavado túnel" (junto al
 * lavado único y el adicional, que también rigen en los dos canales). $0 o sin
 * fila = pack apagado: no se ofrece en ningún canal (mismo criterio que un
 * servicio sin precio, ver preciosPublicos). */
export function precioPromoLavados(precios: Precios, id: IdPromoLavados): number {
  return precios[PROMOS_LAVADOS[id].key]?.normal || 0;
}

export function precioPromo2Lavados(precios: Precios): number {
  return precioPromoLavados(precios, "promo_2_lavados");
}

/**
 * Upgrade a Promo 4 Lavados (oct-2026, reemplaza al upgrade a Plan X5): quien
 * pagó un lavado único y sigue sin plan vigente paga este adicional y se lleva
 * los 3 tickets que le faltan para completar la Promo 4 Lavados — como si
 * hubiera comprado el pack en vez del lavado (ver cuponesPromoLavados con
 * `yaCanjeados`). Los tickets valen 30 días desde que PAGA el upgrade (hasta
 * el 18-dic-2026 se contaban desde el lavado, que le comía días al cliente que
 * lo compraba al día siguiente). Esta clave es la fila de `precios` y el
 * `Venta.tipo` del mesón; la web le suma " (Web)", igual que los packs.
 */
export const UPGRADE_PACK_KEY = "Upgrade a Promo 4 Lavados";
export const PRECIO_UPGRADE_PACK = 9990;
/** Tickets que entrega el upgrade: los del pack menos el lavado ya pagado. */
export const TICKETS_UPGRADE_PACK = PROMOS_LAVADOS.promo_5_lavados.lavados - 1;

/** Precio del upgrade, editable en Configuración. Sin fila vale el de siempre;
 * con la fila en $0 queda apagado en los dos canales. */
export function precioUpgradePack(precios: Precios): number {
  return precios[UPGRADE_PACK_KEY] ? precios[UPGRADE_PACK_KEY].normal : PRECIO_UPGRADE_PACK;
}

/**
 * Upgrade del lavado con descuento (oct-2026): el que pagó su lavado único
 * con cupón no entra al upgrade a Promo 4 Lavados, pero se le ofrece este
 * otro — paga el adicional y se lleva una Promo 2 Lavados entera para esa
 * patente, vigente 30 días desde que paga el upgrade (ver
 * ventaUpgradeDescuentoElegible). Desde el 18-dic-2026 también en la web (ver
 * OfertaPlan.upgradeDescuento), con la variante " (Web)" como los packs.
 */
export const UPGRADE_DESCUENTO_KEY = "Upgrade a Promo 2 Lavados (Descuento)";
export const PRECIO_UPGRADE_DESCUENTO = 9990;
export const TICKETS_UPGRADE_DESCUENTO = PROMOS_LAVADOS.promo_2_lavados.lavados;

/** Mismo criterio que precioUpgradePack: sin fila vale el de siempre, $0 lo apaga. */
export function precioUpgradeDescuento(precios: Precios): number {
  return precios[UPGRADE_DESCUENTO_KEY] ? precios[UPGRADE_DESCUENTO_KEY].normal : PRECIO_UPGRADE_DESCUENTO;
}

/**
 * ¿Esta venta es el "Lavado único" del que puede nacer el upgrade? El
 * presencial, o el comprado por /pagar ya canjeado en el túnel (`canjeadaEn`,
 * ver registrarIngresoLavadoWeb): uno sin canjear sigue siendo un vale
 * pendiente (ver ventaLavadoWebPendiente), y convertirlo en tickets lo dejaría
 * huérfano.
 */
export function esVentaLavadoUnicoUpgradable(venta: Pick<Venta, "tipo" | "canjeadaEn">): boolean {
  return venta.tipo === LAVADO_UNICO_KEY || (venta.tipo === LAVADO_UNICO_WEB_TIPO && !!venta.canjeadaEn);
}

/**
 * El lavado único del cliente que todavía se puede completar a Promo 4
 * Lavados: el más reciente, si fue hace menos de `horasVentana` (ver
 * ConfigGlobal.horasVentanaUpgradePlan) y si no se completó ya — el upgrade
 * va una vez por lavado, y después de pagarlo la venta del upgrade queda más
 * nueva que el lavado. Un lavado pagado con cupón de descuento no da
 * derecho al upgrade (desde oct-2026, un lavado con descuento o con ticket no
 * suma a otras promociones; los de ticket ni siquiera generan venta) — ese
 * tiene el suyo, ver ventaUpgradeDescuentoElegible.
 */
export function ventaUpgradeElegible(
  ventas: Venta[],
  clienteId: string,
  horasVentana: number,
  ahora: Date = new Date()
): Venta | undefined {
  const ultima = ultimoLavadoSinUpgrade(ventas, clienteId, horasVentana, ahora);
  return ultima && !ultima.viaCupon ? ultima : undefined;
}

/** El lavado único pagado con cupón que todavía se puede completar con el
 * upgrade del lavado con descuento (ver UPGRADE_DESCUENTO_KEY): misma
 * ventana y misma regla de una vez por lavado que ventaUpgradeElegible. */
export function ventaUpgradeDescuentoElegible(
  ventas: Venta[],
  clienteId: string,
  horasVentana: number,
  ahora: Date = new Date()
): Venta | undefined {
  const ultima = ultimoLavadoSinUpgrade(ventas, clienteId, horasVentana, ahora);
  return ultima?.viaCupon ? ultima : undefined;
}

function ultimoLavadoUpgradable(ventas: Venta[], clienteId: string): Venta | undefined {
  return ventas
    .filter((v) => v.clienteId === clienteId && esVentaLavadoUnicoUpgradable(v))
    .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())[0];
}

function ultimoLavadoSinUpgrade(ventas: Venta[], clienteId: string, horasVentana: number, ahora: Date): Venta | undefined {
  const ultima = ultimoLavadoUpgradable(ventas, clienteId);
  if (!ultima) return undefined;
  if (ahora.getTime() - new Date(ultima.fecha).getTime() > horasVentana * 3600 * 1000) return undefined;
  return upgradeYaComprado(ventas, clienteId) ? undefined : ultima;
}

/** ¿Es la venta de uno de los dos upgrades del lavado único? startsWith: la
 * venta del mesón es la clave pelada y la de la web le suma " (Web)" (ver
 * aplicarRetornoWebpay). */
export function esVentaUpgradeLavado(tipo: string): boolean {
  return tipo.startsWith(UPGRADE_PACK_KEY) || tipo.startsWith(UPGRADE_DESCUENTO_KEY);
}

/**
 * La venta del upgrade que ya completó el último lavado único del cliente, o
 * undefined si ese lavado sigue sin completar. A diferencia de las de arriba
 * no mira la ventana de horas: responde solo "¿ya lo compró?", que es lo que
 * hay que volver a preguntar justo antes de cobrar (ver conUpgradeSinRepetir y
 * upgradeYaVendido) — un pago empezado a tiempo no se rechaza por tardar.
 */
export function upgradeYaComprado(ventas: Venta[], clienteId: string): Venta | undefined {
  const lavado = ultimoLavadoUpgradable(ventas, clienteId);
  if (!lavado) return undefined;
  const desde = new Date(lavado.fecha).getTime();
  return ventas.find((v) => v.clienteId === clienteId && esVentaUpgradeLavado(v.tipo) && new Date(v.fecha).getTime() >= desde);
}

/**
 * Cuántos lavados suma el upgrade que le corresponde a ESTA venta de lavado
 * único: TICKETS_UPGRADE_PACK si la pagó sin cupón (Promo 4 Lavados) o
 * TICKETS_UPGRADE_DESCUENTO si la pagó con uno (Promo 2 Lavados Descuento).
 * undefined = esa venta ya no tiene upgrade (plan vigente, ventana cerrada, ya
 * lo compró, hay un lavado más nuevo, o el upgrade está apagado con precio $0).
 *
 * Es el mismo criterio con que el mesón y Mi Cuenta deciden qué cobrar (ver
 * useOperadorFoundResult y calcularOfertasPlan), compartido a propósito: así el
 * {{lavadosUpgrade}} de un SMS o un correo (ver @/lib/whatsapp/reglas/motor)
 * nunca promete un número distinto del que el cliente ve al pagar.
 *
 * `ahora` mueve SOLO la ventana del lavado: el plan vigente se mide siempre
 * contra hoy (planStatus, como en toda la app, ver sigueVigenteHoy), así que
 * esto no sirve para reconstruir un momento pasado — en producción se llama
 * sin `ahora` (ver lavadosUpgradeVigente en @/lib/whatsapp/reglas).
 */
export function lavadosUpgradeDeVenta(
  cliente: Cliente,
  ventas: Venta[],
  venta: Pick<Venta, "id">,
  horasVentana: number,
  precios: Precios,
  ahora: Date = new Date()
): number | undefined {
  if (planStatus(cliente).cls !== "bad") return undefined;
  if (ventaUpgradeElegible(ventas, cliente.id, horasVentana, ahora)?.id === venta.id) {
    return precioUpgradePack(precios) > 0 ? TICKETS_UPGRADE_PACK : undefined;
  }
  if (ventaUpgradeDescuentoElegible(ventas, cliente.id, horasVentana, ahora)?.id === venta.id) {
    return precioUpgradeDescuento(precios) > 0 ? TICKETS_UPGRADE_DESCUENTO : undefined;
  }
  return undefined;
}

/** Precio vigente de un servicio del catálogo, editable por el administrador desde Configuración; si no se ha guardado uno, es 0. */
export function precioServicio(precios: Precios, servicioId: string): number {
  return (precios[servicioId] && precios[servicioId].normal) || 0;
}

/**
 * Precio de un servicio para un tamaño de vehículo dado (ver PreciosTamano):
 * si el servicio no tiene fila en `preciosTamano`, o el tamaño puntual quedó
 * en 0 sin cargar, cae al precio flat de `precios` (precioServicio) — así un
 * servicio recién agregado no muestra $0 mientras el admin no haya cargado
 * los 4 precios por tamaño.
 */
export function precioServicioTamano(
  precios: Precios,
  preciosTamano: PreciosTamano,
  servicioId: string,
  tamano: TamanoVehiculo
): number {
  return preciosTamano[servicioId]?.[tamano] || precioServicio(precios, servicioId);
}
