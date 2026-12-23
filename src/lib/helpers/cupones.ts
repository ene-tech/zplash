import type { Cliente, Cupon, Venta } from "@/types";
import { findClient } from "./clientes";
import { diaCaja, finDelDiaSantiago, fmtCaducidad, fmtFecha } from "./fechas";
import {
  DIAS_PROMO_VIP,
  HORAS_VENTANA_RECOMPRA_PACK,
  KEYS_PROMOS_LAVADOS,
  PACK_RECOMPRA_2,
  PROMOS_LAVADOS,
  PROMO_VIP_KEY,
  TICKETS_VIP_PATENTE,
  fmtCLP,
  type IdPromoLavados,
} from "./precios";
import { limpiarRut, normPlate } from "./validadores";
import { rechazoCodigoReferido } from "@/lib/referidos";

/** Alfabeto sin 0/O ni 1/I para evitar confusiones al leer o tipear el código. */
const ALFABETO_CUPON = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// getRandomValues y no Math.random(): un código de cupón es canjeable por un
// lavado (ver canjearCupon), así que vale plata. Math.random() en V8 es
// xorshift128+ — observando unos pocos códigos emitidos se puede reconstruir
// su estado y predecir los siguientes, y los lotes de Pack Empresa se emiten
// justamente de a decenas seguidas. Web Crypto y no crypto.randomInt de Node
// porque este módulo entra en el barrel de @/lib/helpers, que también se
// importa desde componentes del navegador.
//
// El alfabeto tiene 32 caracteres y 256 % 32 === 0, así que `byte % 32` no
// introduce sesgo (con un largo que no divida a 256 habría que descartar los
// bytes del último tramo incompleto en vez de tomar el módulo).
export function generarCodigoCupon(existentes: Set<string>): string {
  let codigo: string;
  do {
    const bytes = new Uint8Array(6);
    globalThis.crypto.getRandomValues(bytes);
    codigo = Array.from(bytes, (b) => ALFABETO_CUPON[b % ALFABETO_CUPON.length]).join("");
  } while (existentes.has(codigo));
  return codigo;
}

/** true si esta patente ya gastó el descuento. Un descuento normal es de un
 * solo uso global (`usado`); uno de "un uso por patente" (promo abierta que
 * circula pública) sigue vivo hasta caducar y lleva en `patentesUsadas` las
 * que ya lo canjearon. */
export function descuentoGastadoPor(cupon: Pick<Cupon, "usado" | "unUsoPorPatente" | "patentesUsadas">, patente: string): boolean {
  if (!cupon.unUsoPorPatente) return cupon.usado;
  const p = normPlate(patente);
  return (cupon.patentesUsadas || []).some((x) => normPlate(x) === p);
}

/** true si el descuento se puede cobrar por este canal. Un cupón sin `canal`
 * (los emitidos antes del campo) o con "ambos" vale en los dos, así que el
 * default nunca restringe nada que hoy funcione.
 *
 * Único lugar donde se decide: lo consultan las DOS puertas por las que entra
 * un descuento a un cobro — resolverDescuento (código tipeado en el mesón) y
 * cuponDescuentoDePatente (el que se aplica solo con leer la patente, tanto en
 * el mesón como en los cobros web). */
export function cuponValeEnCanal(cupon: Pick<Cupon, "canal">, canal: "web" | "local"): boolean {
  return !cupon.canal || cupon.canal === "ambos" || cupon.canal === canal;
}

/** Patentes a las que está atado un descuento: la asignada o, si se emitió para
 * varias, la lista (`patentesAutorizadas`: lo usa una sola vez cualquiera de
 * ellas). Vacío = abierto, lo usa cualquier patente con el código. */
export function patentesDeDescuento(cupon: Pick<Cupon, "patenteAsignada" | "patentesAutorizadas">): string[] {
  return cupon.patenteAsignada ? [cupon.patenteAsignada] : cupon.patentesAutorizadas || [];
}

const NOMBRES_DIA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
/** Orden en que se leen los días (la semana parte el lunes). */
export const ORDEN_DIAS_SEMANA = [1, 2, 3, 4, 5, 6, 0];
export const LETRA_DIA = ["D", "L", "M", "M", "J", "V", "S"];

/** Día de la semana (0 = domingo) de un día "YYYY-MM-DD". */
function diaSemanaYMD(ymdChile: string): number {
  return new Date(`${ymdChile}T12:00:00Z`).getUTCDay();
}

/** Inicio (00:00 de Chile) del día "YYYY-MM-DD", como ISO: el `validoDesde`
 * que guarda el formulario de creación. */
export function inicioDelDiaSantiago(ymdChile: string): string {
  const diaAnterior = new Date(new Date(`${ymdChile}T12:00:00Z`).getTime() - 86400000);
  return new Date(new Date(finDelDiaSantiago(diaAnterior)).getTime() + 1000).toISOString();
}

/** Los días permitidos dichos como se le leen al cliente: "de lunes a
 * jueves", "lunes, miércoles y viernes", "los sábados". Vacío = todos. */
export function fmtDiasSemana(dias: number[] | undefined): string {
  const lista = ORDEN_DIAS_SEMANA.filter((d) => dias?.includes(d));
  if (!lista.length || lista.length === 7) return "todos los días";
  if (lista.length === 1) return `los ${NOMBRES_DIA[lista[0]]}${lista[0] === 0 || lista[0] === 6 ? "s" : ""}`;
  const pos = lista.map((d) => ORDEN_DIAS_SEMANA.indexOf(d));
  const seguidos = pos.every((p, i) => i === 0 || p === pos[i - 1] + 1);
  if (seguidos && lista.length >= 3) return `de ${NOMBRES_DIA[lista[0]]} a ${NOMBRES_DIA[lista[lista.length - 1]]}`;
  const nombres = lista.map((d) => NOMBRES_DIA[d]);
  return `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

function fmtDiaConNombre(ymdChile: string): string {
  const [y, m, d] = ymdChile.split("-");
  return `${NOMBRES_DIA[diaSemanaYMD(ymdChile)]} ${d}-${m}-${y}`;
}

/** Por qué este ticket o descuento NO se puede usar hoy aunque esté vivo
 * (sin usar y sin caducar): todavía no empieza su vigencia (`validoDesde`) o
 * hoy no es uno de sus días (`diasSemana`). undefined = se puede usar. El
 * texto es para que el mesón se lo diga al cliente tal cual: "Este ticket está
 * vigente a partir del lunes 30-11-2026, de lunes a jueves".
 *
 * Único lugar donde se decide: lo consultan el canje de tickets (con y sin
 * código), resolverDescuento y cuponDescuentoDePatente (mesón y web). */
export function restriccionDeUso(
  c: Pick<Cupon, "tipo" | "validoDesde" | "diasSemana" | "fechaCaducidad">,
  ahora: Date = new Date()
): string | undefined {
  const hoy = diaCaja(ahora.toISOString());
  const desde = c.validoDesde ? diaCaja(c.validoDesde) : undefined;
  const dias = c.diasSemana?.length && c.diasSemana.length < 7 ? c.diasSemana : undefined;
  const que = c.tipo === "descuento" ? "Este descuento" : "Este ticket";
  const cuando = dias ? `, ${fmtDiasSemana(dias)}` : "";
  if (desde && hoy < desde) {
    return `${que} está vigente a partir del ${fmtDiaConNombre(desde)}${cuando}`;
  }
  if (dias && !dias.includes(diaSemanaYMD(hoy))) {
    // El próximo día que sirve, si llega antes de que caduque.
    const fin = diaCaja(c.fechaCaducidad);
    let proximo: string | undefined;
    for (let i = 1; i <= 7; i++) {
      const dia = diaCaja(new Date(ahora.getTime() + i * 86400000).toISOString());
      if (dia > fin) break;
      if (dias.includes(diaSemanaYMD(dia))) {
        proximo = dia;
        break;
      }
    }
    return (
      `${que} se puede usar solo ${fmtDiasSemana(dias)} y hoy es ${NOMBRES_DIA[diaSemanaYMD(hoy)]}` +
      (proximo ? `: el próximo día que sirve es el ${fmtDiaConNombre(proximo)}` : ": ya no le queda ningún día válido antes de caducar")
    );
  }
  return undefined;
}

/** Valida un código de descuento (tipo "descuento") para una patente dada, antes de aplicarlo a una venta.
 * Si el cupón no está atado a ninguna patente (ver patentesDeDescuento), es "abierto": lo puede usar cualquiera.
 *
 * `clientes` va obligatorio (y no con default `[]`) a propósito: es lo que
 * decide la restricción "solo clientes nuevos", y una lista vacía por omisión
 * la apagaría en silencio justo donde se calcula un precio a cobrar. */
export function resolverDescuento(
  codigoCrudo: string,
  patente: string,
  cupones: Cupon[],
  clientes: Cliente[]
): { ok: true; cupon: Cupon } | { ok: false; msg: string } {
  const codigo = codigoCrudo.trim().toUpperCase();
  const cupon = cupones.find((c) => c.codigo === codigo);
  if (!cupon) return { ok: false, msg: "Código de descuento no encontrado o ya caducado" };
  if (cupon.tipo !== "descuento") return { ok: false, msg: "Este código no es un descuento válido" };
  if (descuentoGastadoPor(cupon, patente)) {
    return { ok: false, msg: cupon.unUsoPorPatente ? "Esta patente ya usó este descuento" : "Este descuento ya fue usado" };
  }
  if (new Date(cupon.fechaCaducidad) < new Date()) return { ok: false, msg: "Este descuento está caducado" };
  const restriccion = restriccionDeUso(cupon);
  if (restriccion) return { ok: false, msg: restriccion };
  const atadas = patentesDeDescuento(cupon);
  if (atadas.length && !atadas.includes(patente)) {
    return { ok: false, msg: atadas.length > 1 ? "Este descuento fue asignado a otras patentes" : "Este descuento fue asignado a otra patente" };
  }
  // El canal va fijo en "local": los tres caminos que llaman acá son del
  // perfil operador (mesón). La web nunca pide tipear un código — aplica el
  // descuento por patente vía cuponDescuentoDePatente, que filtra por su
  // cuenta.
  if (!cuponValeEnCanal(cupon, "local")) {
    return { ok: false, msg: "Este descuento es solo para pagos por la web" };
  }
  // "Cliente nuevo" = patente sin ficha, la misma definición que usa el
  // descuento de bienvenida (/api/cliente/descuento-bienvenida): es lo único
  // que el mesón puede verificar con el auto delante.
  if (cupon.soloClientesNuevos && findClient(clientes, patente)) {
    return { ok: false, msg: "Este descuento es solo para clientes nuevos" };
  }
  const rechazoReferido = rechazoCodigoReferido(cupon, patente, cupones);
  if (rechazoReferido) return { ok: false, msg: rechazoReferido };
  return { ok: true, cupon };
}

/** Quema el descuento para esta patente. Único lugar donde se decide CÓMO se
 * quema, porque son dos formas distintas: el descuento normal muere entero
 * (`usado`), y el de "un uso por patente" solo suma la patente a la lista y
 * sigue vigente para el resto.
 *
 * ponytail: la lista se reescribe entera en el commit del mesón, así que dos
 * cajas cobrando el MISMO código en el mismo instante pueden pisarse y perder
 * un uso (la segunda patente podría volver a canjearlo). Misma ventana que ya
 * tiene `usado` hoy y son segundos de riesgo con un solo mesón; si algún día
 * hay varias cajas en paralelo, el append va server-side en SQL
 * (`patentes_usadas || to_jsonb(patente)` con el NOT @> en el WHERE, igual que
 * el `usado = false` de consumirCupon). */
export function marcarDescuentoUsado(cupon: Cupon, patente: string, operador: string | undefined, ahora: string): Cupon {
  const p = normPlate(patente);
  if (cupon.unUsoPorPatente) {
    return { ...cupon, patentesUsadas: [...(cupon.patentesUsadas || []), p] };
  }
  return { ...cupon, usado: true, patenteUso: p, fechaUso: ahora, operadorUso: operador || "" };
}

/** Monto a descontar del precio base: si el cupón es de porcentaje, se calcula sobre precioBase; si no, es el monto fijo.
 * Recibe solo los dos campos que usa (no el Cupon completo) para que también sirva sobre un cupón que aún no
 * existe en BD — ver montoDescuento/montoAPagar en construirVariables (@/lib/whatsapp/reglas/motor). */
export function montoDescuento(cupon: Pick<Cupon, "esPorcentaje" | "valor">, precioBase: number): number {
  return cupon.esPorcentaje ? Math.round((precioBase * cupon.valor) / 100) : cupon.valor;
}

/** Lote de los vales a favor que emite una devolución de la tienda
 * (registrarDevolucionPos): `Devolución <fecha>`. Es plata del cliente: se usa
 * cuando él entrega el código, nunca solo con leer la patente. */
export const PREFIJO_VALE_TIENDA = "Devolución ";

/** Cupón "descuento" sin usar, vigente y atado a esta patente: el que se aplica
 * con solo leer la patente, sin que nadie tipee un código. Si hay varios, el
 * que vence antes (si no, un cupón lejano tapa a uno que caduca mañana).
 *
 * Mismo criterio en los cuatro sitios que lo cobran — mesón (sobre `data.cupones`
 * ya cargado) y los tres caminos de cobro web, que primero lo buscan en la base
 * (ver buscarCuponDescuentoPlan en @/lib/pagos). `canal` va obligatorio (y no
 * con default) justo porque son esos dos mundos: un default dejaría pasar en
 * silencio un descuento "solo local" a un cobro por web. */
export function cuponDescuentoDePatente(
  lista: Cupon[],
  patente: string,
  canal: "web" | "local",
  ahora: Date = new Date(),
  // true solo en los cobros del Plan X3: el descuento del primer mes del X3
  // (ver esCuponSoloX3) no rebaja ninguna otra cosa.
  paraPlanX3 = false
): Cupon | undefined {
  return lista
    .filter(
      (c) =>
        c.tipo === "descuento" &&
        !c.usado &&
        patentesDeDescuento(c).includes(patente) &&
        new Date(c.fechaCaducidad) > ahora &&
        cuponValeEnCanal(c, canal) &&
        !c.nombreLote.startsWith(PREFIJO_VALE_TIENDA) &&
        // Uno que hoy no sirve (todavía no empieza o no es su día) no rebaja
        // ningún cobro; el mesón lo avisa aparte (descuentoNoUsableHoy).
        !restriccionDeUso(c, ahora) &&
        (paraPlanX3 || !esCuponSoloX3(c))
    )
    .sort((a, b) => new Date(a.fechaCaducidad).getTime() - new Date(b.fechaCaducidad).getTime())[0];
}

/** El descuento atado a esta patente que está vivo pero HOY no se puede usar
 * (ver restriccionDeUso), con el motivo: el mesón se lo cuenta al cliente en
 * vez de cobrarle el precio completo sin explicación. */
export function descuentoNoUsableHoy(
  lista: Cupon[],
  patente: string,
  ahora: Date = new Date()
): { cupon: Cupon; motivo: string } | undefined {
  for (const c of lista) {
    if (c.tipo !== "descuento" || c.usado || !patentesDeDescuento(c).includes(patente)) continue;
    if (new Date(c.fechaCaducidad) <= ahora || !cuponValeEnCanal(c, "local") || esCuponSoloX3(c)) continue;
    const motivo = restriccionDeUso(c, ahora);
    if (motivo) return { cupon: c, motivo };
  }
  return undefined;
}

/** El descuento que el mesón aplica a un cliente CON ficha: primero el código
 * que el operador tipeó, si sigue valiendo para esta patente (ver
 * resolverDescuento); si no, el atado a la patente (cuponDescuentoDePatente).
 * Los códigos abiertos (sin patenteAsignada: los "-amigo" de una campaña, los
 * de referido) solo entran tipeados, y antes se ignoraban a cualquier patente
 * registrada — el panel decía "válido" y se cobraba el precio completo
 * (oct-2026). */
export function cuponDescuentoMeson(
  codigoTipeado: string | undefined,
  patente: string,
  cupones: Cupon[],
  clientes: Cliente[]
): Cupon | undefined {
  const tipeado = codigoTipeado ? resolverDescuento(codigoTipeado, patente, cupones, clientes) : undefined;
  return tipeado?.ok ? tipeado.cupon : cuponDescuentoDePatente(cupones, patente, "local");
}

/** Todos los códigos vivos de un cliente, del más nuevo al más viejo: los
 * descuentos atados a su patente, los tickets ("vale") cuyo lote la autoriza
 * —los dos que emite el atajo "Entregar cupón" de la ficha de cliente— y los
 * de un Pack Empresa comprado con su correo o su RUT, que no traen patente y
 * hasta ahora solo se veían en el portal ("Mis tickets y cupones", ver
 * cuponesDeLaCuenta en /api/cliente/mi-cuenta). El correo también ata los
 * códigos que el propio cliente sumó desde el portal (ver /agregar-cupon).
 *
 * Un "vale" SIN patentes, correo ni RUT es un lote abierto (cualquiera lo
 * canjea, ver patenteAutorizadaParaCupon): no es de este cliente y no se
 * muestra en su ficha, si no cada ficha listaría el pack empresa entero.
 *
 * Y al revés: un código atado a patentes que no incluyen ésta no se muestra
 * aunque calce el correo o el RUT, porque acá no se puede canjear (misma regla
 * que el canje: patentesAutorizadas para un "vale", patentesDeDescuento para
 * un descuento, ver resolverDescuento). Una persona con dos autos y un correo
 * veía el ticket de un auto en la ficha del otro. */
export function cuponesVigentesDeCliente(
  lista: Cupon[],
  cliente: Pick<Cliente, "patente" | "email" | "rut">,
  ahora: Date = new Date()
): Cupon[] {
  const esDelCliente = cuponEsDeCliente(cliente);
  return lista
    .filter((c) => !c.usado && new Date(c.fechaCaducidad) > ahora && esDelCliente(c))
    .sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
}

/** Criterio de cuponesVigentesDeCliente para decidir si un código es de este
 * cliente (ver la explicación ahí), sin mirar si está usado o vencido. */
function cuponEsDeCliente(cliente: Pick<Cliente, "patente" | "email" | "rut">): (c: Cupon) => boolean {
  const p = normPlate(cliente.patente);
  const email = (cliente.email || "").trim().toLowerCase();
  const rut = limpiarRut(cliente.rut);
  return (c) =>
    (c.tipo === "descuento" && c.patenteAsignada ? normPlate(c.patenteAsignada) === p : patenteAutorizadaParaCupon(c, p)) &&
    // `!!p`: una ficha sin patente (comprador de la tienda) no es dueña
    // de los códigos sin patente asignada, que son abiertos.
    ((!!p && normPlate(c.patenteAsignada || "") === p) ||
      (!!c.patentesAutorizadas?.length && patenteAutorizadaParaCupon(c, p)) ||
      (!!email && (c.email || "").trim().toLowerCase() === email) ||
      (!!rut && limpiarRut(c.rut) === rut));
}

/** Tickets ("vale") de este cliente que vencieron sin usarse, agrupados por
 * lote y fecha de caducidad (un pack que vence entero es una sola fila), del
 * más reciente al más viejo. Para el historial de la ficha. Un ticket anulado
 * por nota de crédito queda usado=true, así que no aparece acá. */
export function ticketsVencidosDeCliente(
  lista: Cupon[],
  cliente: Pick<Cliente, "patente" | "email" | "rut">,
  ahora: Date = new Date()
): { fecha: string; lote: string; cantidad: number }[] {
  const esDelCliente = cuponEsDeCliente(cliente);
  const grupos = new Map<string, { fecha: string; lote: string; cantidad: number }>();
  for (const c of lista) {
    if (c.tipo !== "vale" || c.usado || new Date(c.fechaCaducidad) > ahora || !esDelCliente(c)) continue;
    const clave = `${c.nombreLote}|${c.fechaCaducidad}`;
    const g = grupos.get(clave);
    if (g) g.cantidad++;
    else grupos.set(clave, { fecha: c.fechaCaducidad, lote: c.nombreLote, cantidad: 1 });
  }
  return [...grupos.values()].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}

/** Precio final tras aplicar el cupón (nunca baja de $0). Se usa tanto para
 * PINTAR el precio como para COBRARLO, en el mesón y en la web: la pantalla no
 * puede anunciar un monto distinto del que se termina cobrando (mismo principio
 * que documenta /api/pagos/estado).
 *
 * ponytail: si el descuento cubre el total el precio queda en $0 — el mesón lo
 * soporta (no pide método de pago), pero Webpay/Oneclick no pueden cobrar $0 y
 * el pago se rechaza con "El monto a cobrar debe ser mayor a $0". Con los
 * montos reales (descuentos de $2.000-$3.000 contra planes de $20.000+) no
 * pasa; si algún día se emiten cupones de 100%, hay que decidir ahí si el plan
 * se entrega sin pasar por Transbank. */
export function precioConCupon(precio: number, cupon: Pick<Cupon, "esPorcentaje" | "valor"> | undefined | null): number {
  if (!cupon) return precio;
  return Math.max(0, precio - montoDescuento(cupon, precio));
}

// Lotes del descuento de primera vez que entrega el bot de WhatsApp: la
// Opción 5 del menú y quien llega desde un anuncio de Meta (ver
// iniciarDesdeAnuncio en @/lib/whatsapp/router).
export const LOTE_PRIMERA_VEZ_WHATSAPP = "WhatsApp - Primera vez";
export const LOTE_ANUNCIO_META = "WhatsApp - Anuncio Meta";

/** Lote del código abierto que llega una hora después de un lavado único
 * (accion "cupon_abierto"): descuento para la próxima visita, de cualquier
 * patente, sin premio de referido. */
export const LOTE_CUPON_PROXIMA_VISITA = "Próxima visita";

/** Lote del descuento del primer mes del Plan X3 (promo de nov-2026, reglas
 * "fin_pack_x3" y "habitual_sin_plan"): solo rebaja el primer cobro del X3 —
 * ni el X5, ni un lavado suelto, ni el mesón (ver cuponDescuentoDePatente). */
export const LOTE_CUPON_PRIMER_MES_X3 = "Primer mes Plan X3";

export function esCuponSoloX3(cupon: Pick<Cupon, "nombreLote">): boolean {
  return cupon.nombreLote === LOTE_CUPON_PRIMER_MES_X3;
}

/** Lote del descuento por días sin venir (rellamado, tipoEvento "sin_visita"). */
export const LOTE_CUPON_SIN_VISITA = "Vuelve - sin visitas";

/** true si el descuento es solo para el Lavado Full Túnel (en el mesón o el
 * lavado único comprado por la web) y no rebaja ningún plan. Es el rellamado,
 * que el dueño dejó solo para el lavado el 22-dic-2026. */
export function esCuponSoloLavado(cupon: Pick<Cupon, "nombreLote">): boolean {
  return cupon.nombreLote === LOTE_CUPON_SIN_VISITA;
}

/** El descuento web de esta patente que puede rebajar un PLAN (Webpay,
 * Oneclick, renovación automática): el de cuponDescuentoDePatente sin los que
 * son solo para el lavado (ver esCuponSoloLavado). Se filtra antes de elegir,
 * para que uno solo-lavado que vence primero no tape a otro que sí vale. */
export function cuponDescuentoDePlan(lista: Cupon[], patente: string, ahora: Date = new Date(), paraPlanX3 = false): Cupon | undefined {
  return cuponDescuentoDePatente(
    lista.filter((c) => !esCuponSoloLavado(c)),
    patente,
    "web",
    ahora,
    paraPlanX3
  );
}

const LOTES_SOLO_TUNEL = [LOTE_PRIMERA_VEZ_WHATSAPP, LOTE_ANUNCIO_META, LOTE_CUPON_PROXIMA_VISITA];

/** true si el cupón también rebaja el "Solo túnel (sin aspirado)". El resto
 * de los descuentos son para el Lavado Full Túnel; el de primera vez no,
 * porque el anuncio promete el exterior a $4.990 y el cliente elige si lo usa
 * con o sin aspirado (pedido del usuario, 26-oct-2026). El de próxima visita
 * tampoco: su SMS promete "$7.990 (o $4.990 sin aspirado)" (28-oct-2026). */
export function cuponValeEnSoloTunel(cupon: Pick<Cupon, "nombreLote" | "esPorcentaje">): boolean {
  return !cupon.esPorcentaje && LOTES_SOLO_TUNEL.includes(cupon.nombreLote);
}

/** true si la patente puede canjear este cupón: los cupones tipo "vale" de un
 * pack empresa pueden traer una lista de patentes autorizadas (la flota para
 * la que se contrató el lote); sin lista (vacía/undefined) el cupón queda
 * abierto, cualquier patente puede canjearlo (comportamiento original). */
export function patenteAutorizadaParaCupon(cupon: Pick<Cupon, "patentesAutorizadas">, patente: string): boolean {
  if (!cupon.patentesAutorizadas || cupon.patentesAutorizadas.length === 0) return true;
  return cupon.patentesAutorizadas.includes(normPlate(patente));
}

/** Los tickets de la Promo 2 Lavados (ver PROMO_2_LAVADOS_KEY) para una
 * patente: un lote de LAVADOS_PROMO_2_LAVADOS "vale" que solo ese auto puede
 * canjear (patentesAutorizadas), con DIAS_PROMO_2_LAVADOS de vigencia desde la
 * compra. `valor` es lo que costó cada uno (mismo criterio que un Pack de
 * Tickets, ver valorCupon) y `email` deja los tickets visibles en "Mis
 * tickets y cupones" de Mi Cuenta. Se comparte entre el mesón (commit de
 * AppData) y el retorno de Webpay (insert), para que los dos canales emitan
 * exactamente el mismo producto. `patenteAsignada` no restringe un "vale"
 * (eso lo hace patentesAutorizadas): solo dice de qué auto es en las listas. */
export function cuponesPromo2Lavados(p: Omit<Parameters<typeof cuponesPromoLavados>[0], "promo">): Cupon[] {
  return cuponesPromoLavados({ ...p, promo: "promo_2_lavados" });
}

/** Lo mismo que cuponesPromo2Lavados para cualquier pack de PROMOS_LAVADOS
 * (2 o 4 tickets), o uno que no se vende en /pagar pasando su definición
 * (ver PACK_RECOMPRA_2): misma patente autorizada, vigencia y valor por ticket.
 *
 * `yaCanjeados` es del upgrade a Promo 4 Lavados (ver UPGRADE_PACK_KEY): el
 * lavado único ya pagado cuenta como el ticket 1, así que se emiten solo los
 * que faltan (2/4 a 4/4). `precio` es entonces el del pack completo (lavado +
 * adicional), para que cada ticket valga lo mismo que en un pack comprado de
 * una. La vigencia corre SIEMPRE desde la compra, también en los upgrades
 * (18-dic-2026: antes se contaba desde el lavado, y comprar el upgrade al día
 * siguiente dejaba los tickets con 29 días). */
export function cuponesPromoLavados(p: {
  promo: IdPromoLavados | { key: string; lavados: number; dias: number };
  patente: string;
  email?: string | null;
  precio: number;
  existentes: Set<string>;
  creadoPor: string;
  /** Prefijo de los ids (uno por ticket: `${idBase}-1`, `${idBase}-2`). */
  idBase: string;
  ahora?: Date;
  yaCanjeados?: number;
}): Cupon[] {
  const { key, lavados, dias } = typeof p.promo === "string" ? PROMOS_LAVADOS[p.promo] : p.promo;
  const ahora = p.ahora ?? new Date();
  const yaCanjeados = p.yaCanjeados ?? 0;
  const patente = normPlate(p.patente);
  const fechaCaducidad = finDelDiaSantiago(new Date(ahora.getTime() + dias * 86400000));
  const valor = Math.round(p.precio / lavados);
  return Array.from({ length: lavados - yaCanjeados }, (_, i) => {
    const codigo = generarCodigoCupon(p.existentes);
    p.existentes.add(codigo);
    return {
      id: `${p.idBase}-${i + 1}`,
      codigo,
      nombreLote: key,
      valor,
      numeroLote: yaCanjeados + i + 1,
      totalLote: lavados,
      fechaCaducidad,
      usado: false,
      creadoEn: ahora.toISOString(),
      creadoPor: p.creadoPor,
      tipo: "vale" as const,
      patenteAsignada: patente,
      patentesAutorizadas: [patente],
      email: p.email?.trim().toLowerCase() || undefined,
    };
  });
}

/** Los tickets del upgrade a Promo 4 Lavados (ver UPGRADE_PACK_KEY): los 3
 * que le faltan al lavado único ya pagado (`lavado`, ver ventaUpgradeElegible)
 * para ser el pack, vigentes 30 días desde esta compra. `lavado.precio` entra
 * en el valor por ticket: el pack completo es el lavado más el adicional.
 * Compartido entre el mesón y el retorno de Webpay, igual que
 * cuponesPromoLavados. */
export function cuponesUpgradePack(
  p: Omit<Parameters<typeof cuponesPromoLavados>[0], "promo" | "yaCanjeados" | "precio"> & {
    lavado: Pick<Venta, "precio">;
    precio: number;
  }
): Cupon[] {
  const { lavado, precio, ...resto } = p;
  return cuponesPromoLavados({ ...resto, promo: "promo_5_lavados", precio: lavado.precio + precio, yaCanjeados: 1 });
}

/** Los tickets del upgrade del lavado con descuento (ver
 * UPGRADE_DESCUENTO_KEY): una Promo 2 Lavados entera por el adicional,
 * vigentes 30 días desde esta compra. */
export function cuponesUpgradeDescuento(p: Omit<Parameters<typeof cuponesPromoLavados>[0], "promo" | "yaCanjeados">): Cupon[] {
  return cuponesPromoLavados({ ...p, promo: "promo_2_lavados" });
}

/** Los 5 tickets de la Promo 5 Tickets VIP (ver PROMO_VIP_KEY): los
 * TICKETS_VIP_PATENTE primeros atados a la patente, como un pack, y el último
 * libre — sin patentes autorizadas: lo usa el auto del dueño o cualquier otro
 * tipeando el código (ver esTicketLibreVip). `patenteAsignada` y `email` lo
 * dejan a nombre del dueño en su ficha y en Mi Cuenta, sin restringirlo. */
export function cuponesPromoVip(p: {
  patente: string;
  email?: string | null;
  precio: number;
  existentes: Set<string>;
  creadoPor: string;
  idBase: string;
  ahora?: Date;
}): Cupon[] {
  const ahora = p.ahora ?? new Date();
  const patente = normPlate(p.patente);
  const total = TICKETS_VIP_PATENTE + 1;
  const fechaCaducidad = finDelDiaSantiago(new Date(ahora.getTime() + DIAS_PROMO_VIP * 86400000));
  return Array.from({ length: total }, (_, i) => {
    const codigo = generarCodigoCupon(p.existentes);
    p.existentes.add(codigo);
    return {
      id: `${p.idBase}-${i + 1}`,
      codigo,
      nombreLote: PROMO_VIP_KEY,
      valor: Math.round(p.precio / total),
      numeroLote: i + 1,
      totalLote: total,
      fechaCaducidad,
      usado: false,
      creadoEn: ahora.toISOString(),
      creadoPor: p.creadoPor,
      tipo: "vale" as const,
      patenteAsignada: patente,
      patentesAutorizadas: i < TICKETS_VIP_PATENTE ? [patente] : undefined,
      email: p.email?.trim().toLowerCase() || undefined,
    };
  });
}

/** El ticket libre de una VIP: sirve para cualquier auto, también el del dueño. */
export function esTicketLibreVip(c: Pick<Cupon, "nombreLote" | "patentesAutorizadas">): boolean {
  return c.nombreLote === PROMO_VIP_KEY && !c.patentesAutorizadas?.length;
}

/** Los libres de VIP vivos que compró esta patente: en su ficha van después
 * de sus tickets, para que se gasten primero los que solo sirven a ese auto. */
export function libresVipDePatente(lista: Cupon[], patente: string, ahora: Date = new Date()): Cupon[] {
  const p = normPlate(patente);
  return lista.filter(
    (c) => esTicketLibreVip(c) && !c.usado && new Date(c.fechaCaducidad) > ahora && normPlate(c.patenteAsignada) === p
  );
}

/** Los 2 tickets de la Promo 2 Tickets 15 Días (ver PROMO_RECOMPRA_2_KEY),
 * vigentes desde la compra. */
export function cuponesPromoRecompra2(p: Omit<Parameters<typeof cuponesPromoLavados>[0], "promo" | "yaCanjeados" | "vigenciaDesde">): Cupon[] {
  return cuponesPromoLavados({ ...p, promo: PACK_RECOMPRA_2 });
}

/** Ventana de recompra de esta patente: no le queda ningún ticket vivo de
 * un pack (KEYS_PROMOS_LAVADOS, de 2 o de 4) y no pasaron
 * HORAS_VENTANA_RECOMPRA_PACK desde que terminó el último — al gastar su
 * último ticket o, si le quedaron sin usar, al vencer (desde el 27-oct-2026).
 * Comprar cualquiera de las dos ofertas (VIP o Promo 2 Tickets 15 Días) le
 * deja tickets vivos, así que se apaga sola; al terminar esa compra se abre
 * de nuevo. `vence` es el límite para comprar. */
export function ventanaRecompraPack(lista: Cupon[], patente: string, ahora: Date = new Date()): { vence: string } | undefined {
  const fin = finUltimoPack(lista, patente, ahora);
  if (!fin) return undefined;
  const vence = new Date(fin + HORAS_VENTANA_RECOMPRA_PACK * 3600_000);
  return vence > ahora ? { vence: vence.toISOString() } : undefined;
}

/** Cuándo terminó el último pack de tickets de esta patente (ms): al gastar
 * su último ticket o al vencer con tickets sin usar. undefined si todavía le
 * quedan tickets vivos o nunca tuvo un pack. */
export function finUltimoPack(lista: Cupon[], patente: string, ahora: Date = new Date()): number | undefined {
  const p = normPlate(patente);
  const delAuto = lista.filter(
    (c) => c.tipo === "vale" && KEYS_PROMOS_LAVADOS.includes(c.nombreLote) && !!c.patentesAutorizadas?.length && patenteAutorizadaParaCupon(c, p)
  );
  if (delAuto.some((c) => !c.usado && new Date(c.fechaCaducidad) > ahora)) return undefined;
  // Mismo pack = mismo lote y misma caducidad (el upgrade y la web emiten
  // todos los tickets de una compra con la misma).
  const packs = new Map<string, Cupon[]>();
  for (const c of delAuto) {
    const k = `${c.nombreLote}|${c.fechaCaducidad}`;
    packs.set(k, [...(packs.get(k) ?? []), c]);
  }
  let fin = 0;
  for (const tickets of packs.values()) {
    const terminado = tickets.every((c) => c.usado)
      ? Math.max(...tickets.map((c) => (c.fechaUso ? new Date(c.fechaUso).getTime() : 0)))
      : new Date(tickets[0].fechaCaducidad).getTime();
    fin = Math.max(fin, terminado);
  }
  return fin || undefined;
}

/** Oferta VIP para esta patente: la ventana de recompra (ver
 * ventanaRecompraPack), o `invitacionHasta` (Cliente.invitacionVipHasta):
 * invitación manual, vale hasta esa fecha para quien no tenga tickets vivos,
 * sin mirar el último. */
export function ofertaPromoVip(
  lista: Cupon[],
  patente: string,
  ahora: Date = new Date(),
  invitacionHasta?: string | null
): { vence: string } | undefined {
  if (invitacionHasta && new Date(invitacionHasta) > ahora) {
    const p = normPlate(patente);
    const vivos = lista.some(
      (c) =>
        c.tipo === "vale" &&
        KEYS_PROMOS_LAVADOS.includes(c.nombreLote) &&
        !!c.patentesAutorizadas?.length &&
        patenteAutorizadaParaCupon(c, p) &&
        !c.usado &&
        new Date(c.fechaCaducidad) > ahora
    );
    if (!vivos) return { vence: invitacionHasta };
  }
  return ventanaRecompraPack(lista, patente, ahora);
}

/** Tickets ("vale") que esta patente puede canjear ahora mismo sin código:
 * vivos y con la patente en su lista autorizada — los de la Promo 2 Lavados y
 * los de un Pack de Tickets con flota. Un lote abierto (sin patentes) no
 * entra: ese se sigue canjeando tipeando el código en el panel del Operador.
 * Ordenados por el que vence antes, para gastar primero el que se pierde
 * primero. */
export function ticketsVigentesDePatente(lista: Cupon[], patente: string, ahora: Date = new Date()): Cupon[] {
  const p = normPlate(patente);
  return lista
    .filter(
      (c) =>
        c.tipo === "vale" &&
        !c.usado &&
        new Date(c.fechaCaducidad) > ahora &&
        !!c.patentesAutorizadas?.length &&
        patenteAutorizadaParaCupon(c, p)
    )
    .sort((a, b) => new Date(a.fechaCaducidad).getTime() - new Date(b.fechaCaducidad).getTime());
}

/** Regla "un cupón por patente" del lote (packs de cortesía, canjes de un
 * evento publicitario): cada patente puede canjear un solo cupón del lote,
 * para que la promoción llegue a clientes distintos en vez de que un mismo
 * auto la queme entera. Devuelve el cupón del lote que esa patente ya canjeó
 * — quien llama lo usa para mostrarle el código al operador — o undefined si
 * puede canjear.
 *
 * El lote se identifica por `nombreLote` (la misma agrupación que ve el admin
 * en B2B/Tickets, no hay id de lote) y se cruzan solo cupones que también
 * llevan la regla: así dos lotes homónimos sin ella —ej. los "WhatsApp -
 * Primera vez" del bot, que comparten nombre entre todos los clientes— nunca
 * bloquean un canje. Dos lotes con el mismo nombre y ambos con la regla sí
 * cuentan como uno solo, que es lo esperable si se repite la misma promo. */
export function cuponDelLoteUsadoPorPatente(
  cupon: Pick<Cupon, "id" | "nombreLote" | "unCuponPorPatente">,
  patente: string,
  cupones: Cupon[]
): Cupon | undefined {
  if (!cupon.unCuponPorPatente) return undefined;
  const p = normPlate(patente);
  return cupones.find(
    (c) => c.id !== cupon.id && c.unCuponPorPatente && c.nombreLote === cupon.nombreLote && c.usado && normPlate(c.patenteUso || "") === p
  );
}

/** Qué gana quien tiene el cupón, dicho en sus términos: lo usa el Portal
 * Cliente ("Mis tickets y cupones") y el operador al validar un código a mano.
 * Distinto de valorCupon (@/components/tabs/ventaEmpresa/useCuponesList), que
 * es la vista del admin y muestra lo que costó el cupón: un "vale" de un pack
 * pagado sigue siendo un lavado gratis para quien lo canjea. */
export function beneficioCupon(c: Pick<Cupon, "tipo" | "valor" | "esPorcentaje">): string {
  if (c.tipo !== "descuento") return "Lavado gratis";
  return c.esPorcentaje ? `${c.valor}% de descuento` : `${fmtCLP(c.valor)} de descuento`;
}

/** Todo lo que se sabe de un código, en frases cortas, para la ficha de
 * cliente: qué es, para quién vale (una patente, una flota o abierto), las
 * reglas que lo restringen, de qué lote sale y quién lo emitió. El operador lo
 * lee para contestarle al cliente sin ir a B2B/Tickets a buscarlo. */
export function detalleCupon(c: Cupon, ahora: Date = new Date()): string[] {
  const out: string[] = [c.tipo === "descuento" ? "Descuento" : "Ticket de lavado"];

  if (c.tipo === "descuento") {
    const atadas = patentesDeDescuento(c).map(normPlate);
    out.push(
      !atadas.length ? "Abierto: cualquier patente" : atadas.length === 1 ? `Solo patente ${atadas[0]}` : `Solo patentes ${atadas.join(", ")}`
    );
    if (c.unUsoPorPatente) {
      const n = c.patentesUsadas?.length ?? 0;
      out.push(`Un uso por patente${n ? ` (ya lo usaron ${n})` : ""}`);
    } else {
      out.push("Un solo uso");
    }
    if (c.soloClientesNuevos) out.push("Solo clientes nuevos");
    out.push(c.canal === "web" ? "Solo web" : c.canal === "local" ? "Solo mesón" : "Web y mesón");
  } else {
    const flota = c.patentesAutorizadas ?? [];
    out.push(
      flota.length === 0
        ? "Abierto: cualquier patente"
        : flota.length === 1
          ? `Solo patente ${flota[0]}`
          : `Flota de ${flota.length} patentes`
    );
    // En un "vale", `valor` es lo que costó el ticket (ver valorCupon), no un descuento.
    if (c.valor > 0) out.push(`Costó ${fmtCLP(c.valor)}`);
    if (c.unCuponPorPatente) out.push("Un ticket del lote por patente");
  }

  const dias = Math.ceil((new Date(c.fechaCaducidad).getTime() - ahora.getTime()) / 86400000);
  out.push(`Válido hasta el ${fmtCaducidad(c.fechaCaducidad)} (incluido, quedan ${dias} ${dias === 1 ? "día" : "días"})`);
  if (c.validoDesde) out.push(`Válido desde el ${fmtCaducidad(c.validoDesde)}`);
  if (c.diasSemana?.length && c.diasSemana.length < 7) out.push(`Solo ${fmtDiasSemana(c.diasSemana)}`);
  out.push(c.totalLote > 1 ? `${c.nombreLote} N° ${c.numeroLote}/${c.totalLote}` : `Lote "${c.nombreLote}"`);
  out.push(`Emitido ${fmtFecha(c.creadoEn)}${c.creadoPor ? ` por ${c.creadoPor}` : ""}`);
  if (c.email) out.push(`Correo ${c.email}`);
  if (c.rut) out.push(`RUT ${c.rut}`);
  return out;
}

export type EstadoCupon = { label: string; cls: "ok" | "warn" | "bad" };

/** Estado a mostrar de un cupón: usado, caducado o disponible — compartido
 * entre el panel admin (VentaEmpresaTab) y la consulta pública de tickets por
 * RUT (/api/empresa/tickets), para no duplicar el criterio en ambos lados. */
export function estadoCupon(c: Pick<Cupon, "usado" | "fechaCaducidad">): EstadoCupon {
  if (c.usado) return { label: "Usado", cls: "ok" };
  if (new Date(c.fechaCaducidad) < new Date()) return { label: "Caducado", cls: "bad" };
  return { label: "Disponible", cls: "warn" };
}

/** Separa un texto de patentes por coma, espacio o salto de línea — se usa
 * tanto en la compra web de Packs Empresa como en el generador manual de
 * cupones del admin (B2B/Tickets), para que el cliente/admin pueda pegarlas
 * de un Excel o escribirlas una por línea. */
export function parsearPatentes(texto: string): string[] {
  return texto
    .split(/[\s,;]+/)
    .map((p) => normPlate(p))
    .filter((p, i, arr) => p && arr.indexOf(p) === i);
}
