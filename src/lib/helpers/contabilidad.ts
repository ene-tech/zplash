import type { MovimientoContable } from "@/types";
import { TIPO_VENTA_PRODUCTOS } from "./ventas";

/**
 * Estructura del Estado de Resultados (EERR): los 5 grupos de gasto y a qué
 * sección pertenecen (operacional / no operacional) son fijos — vienen del
 * formato de EERR entregado por el usuario y determinan qué suma y qué
 * resta en el reporte. Lo que SÍ es editable son las glosas (categorías)
 * dentro de cada grupo — ver CategoriaGasto en types.ts y la tabla
 * categorias_gasto.
 */
export interface GrupoGastoEERR {
  grupo: string;
  seccion: "operacional" | "no_operacional";
}

export const GRUPOS_GASTO_EERR: GrupoGastoEERR[] = [
  { grupo: "Otros Costos Directos", seccion: "operacional" },
  { grupo: "Gasto de Remuneraciones", seccion: "operacional" },
  { grupo: "Gastos de Administración", seccion: "operacional" },
  { grupo: "Gastos Financieros Bancarios", seccion: "no_operacional" },
  { grupo: "Otros Egresos Fuera de la Explotación", seccion: "no_operacional" },
];

/** Semilla/fallback para cuando la tabla categorias_gasto está vacía o la
 * migración todavía no corrió — mismo patrón que PERFILES_DEFAULT. */
export const CATEGORIAS_GASTO_DEFAULT: { id: string; nombre: string; grupo: string; activa: boolean }[] = [
  { id: "cg-comisiones-por-venta", nombre: "Comisiones por Venta", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-insumos-de-lavado", nombre: "Insumos de Lavado", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-mantencion-maquinarias", nombre: "Mantención de Maquinarias", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-mantencion-instalaciones", nombre: "Mantención de Instalaciones", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-aseo-limpieza", nombre: "Aseo y Limpieza", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-electricidad", nombre: "Gastos de Electricidad", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-agua-potable", nombre: "Gastos de Agua Potable", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-ropa-utiles", nombre: "Ropa y Útiles de Trabajo", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-combustibles", nombre: "Gastos de Combustibles", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-otros-gastos-directos", nombre: "Otros Gastos Directos", grupo: "Otros Costos Directos", activa: true },
  { id: "cg-sueldo-base", nombre: "Sueldo Base", grupo: "Gasto de Remuneraciones", activa: true },
  { id: "cg-gratificacion", nombre: "Gratificación", grupo: "Gasto de Remuneraciones", activa: true },
  { id: "cg-aguinaldos", nombre: "Aguinaldos", grupo: "Gasto de Remuneraciones", activa: true },
  { id: "cg-aporte-patronal", nombre: "Aporte Patronal", grupo: "Gasto de Remuneraciones", activa: true },
  { id: "cg-servicios-terceros", nombre: "Servicios de Terceros", grupo: "Gasto de Remuneraciones", activa: true },
  { id: "cg-vacaciones", nombre: "Vacaciones", grupo: "Gasto de Remuneraciones", activa: true },
  { id: "cg-honorarios-profesionales", nombre: "Honorarios Profesionales", grupo: "Gastos de Administración", activa: true },
  { id: "cg-gastos-notariales", nombre: "Gastos Notariales", grupo: "Gastos de Administración", activa: true },
  { id: "cg-articulos-oficina", nombre: "Gastos y Artículos de Oficina", grupo: "Gastos de Administración", activa: true },
  { id: "cg-publicidad-papeleria", nombre: "Gastos de Publicidad - Papelería", grupo: "Gastos de Administración", activa: true },
  {
    id: "cg-internet-transmision",
    nombre: "Gastos de Internet y Transmisión de Datos",
    grupo: "Gastos de Administración",
    activa: true,
  },
  { id: "cg-fletes-embalajes", nombre: "Fletes y Embalajes", grupo: "Gastos de Administración", activa: true },
  { id: "cg-seguros", nombre: "Seguros", grupo: "Gastos de Administración", activa: true },
  { id: "cg-arriendos", nombre: "Arriendos", grupo: "Gastos de Administración", activa: true },
  { id: "cg-pasajes-peajes", nombre: "Gastos de Pasajes - Peajes", grupo: "Gastos de Administración", activa: true },
  { id: "cg-cafeteria", nombre: "Gastos de Cafetería y Similares", grupo: "Gastos de Administración", activa: true },
  { id: "cg-seguridad", nombre: "Gastos en Seguridad", grupo: "Gastos de Administración", activa: true },
  { id: "cg-gastos-bancarios", nombre: "Gastos Bancarios", grupo: "Gastos Financieros Bancarios", activa: true },
  {
    id: "cg-costo-venta-activos-fijos",
    nombre: "Costo de Venta por Enajenación de Activos Fijos",
    grupo: "Otros Egresos Fuera de la Explotación",
    activa: true,
  },
];

/** Grupo de una categoría de gasto ya cargada; si no calza con ninguna
 * conocida (dato antiguo, o la categoría fue borrada) cae en "Otros Costos
 * Directos" para no perder el monto del EERR. */
export function categoriaAGrupo(categorias: { nombre: string; grupo: string }[], nombre: string): string {
  return categorias.find((c) => c.nombre === nombre)?.grupo || "Otros Costos Directos";
}

/** Nombres de los dos canales de ingreso con comportamiento especial en
 * MovimientoContableTab: el Túnel siempre se registra como "Pagado" (no
 * puede quedar pendiente) y "Otros" agrega un comentario libre a la
 * descripción. Se referencian por nombre (no por posición en la lista) para
 * que sigan funcionando aunque se agreguen/reordenen otros canales. */
export const CANAL_INGRESO_TUNEL = "Servicios de Lavado / Túnel";
export const CANAL_INGRESO_OTROS = "Otros";

/** Canal de ingreso de la tienda: las ventas del POS de productos no son
 * lavado, y el EERR tiene que poder distinguirlas sin mirar el tipo de cada
 * venta. Ver movimientoContableDesdeVenta. */
export const CANAL_INGRESO_PRODUCTOS = "Venta de Productos";

/** Semilla/fallback para cuando la tabla categorias_ingreso está vacía o la
 * migración todavía no corrió — mismo patrón que CATEGORIAS_GASTO_DEFAULT. */
export const CATEGORIAS_INGRESO_DEFAULT: { id: string; nombre: string; activa: boolean }[] = [
  { id: "ci-tunel", nombre: CANAL_INGRESO_TUNEL, activa: true },
  { id: "ci-productos", nombre: CANAL_INGRESO_PRODUCTOS, activa: true },
  { id: "ci-otros", nombre: CANAL_INGRESO_OTROS, activa: true },
];

/** Categoría (canal de ingreso) del asiento con que se cuadra la caja al
 * cerrar el día — ver ArqueoDia. Texto fijo y no una CategoriaIngreso
 * configurable: es un asiento del sistema, no un canal de venta que alguien
 * pueda renombrar o desactivar desde Configuración. */
export const CATEGORIA_AJUSTE_CIERRE = "Ajuste de cierre de caja";

const PREFIJO_AJUSTE_CIERRE = "mc-ajuste-cierre-";

/** Id nuevo para un asiento de ajuste de ingreso monetario del día
 * ("YYYY-MM-DD"). Un día puede tener varios asientos (unos suman, otros
 * restan) y cada uno es una fila propia: inscribir otro no pisa a los
 * anteriores. Hasta oct-2026 el id era solo prefijo + día (un asiento por
 * día); esos siguen reconociéndose con esAjusteCierre/esAjusteCierreDelDia. */
export function idAjusteCierre(dia: string): string {
  return `${PREFIJO_AJUSTE_CIERRE}${dia}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** true si ese id es el de un asiento de ajuste de cierre (ver
 * idAjusteCierre). Lo usa upsertMovimientosContables para dejar que lo
 * inscriba quien cierra la caja aunque no tenga el módulo "contabilidad". */
export function esAjusteCierre(id: string): boolean {
  return id.startsWith(PREFIJO_AJUSTE_CIERRE);
}

/** true si ese id es un asiento de ajuste de cierre de ese día — tanto el
 * formato viejo (prefijo + día) como el actual (prefijo + día + "-" + único). */
export function esAjusteCierreDelDia(id: string, dia: string): boolean {
  const base = PREFIJO_AJUSTE_CIERRE + dia;
  return id === base || id.startsWith(base + "-");
}

/** Id determinístico para el MovimientoContable derivado de una Venta: como
 * upsertMovimientosContables hace upsert por id, volver a llamar a esta
 * función para la misma venta (p. ej. al cobrar un saldo pendiente)
 * simplemente sobreescribe la misma fila en vez de duplicarla. */
export function idMovimientoContableDeVenta(ventaId: string): string {
  return "mc-venta-" + ventaId;
}

/** Deriva el movimiento contable (ingreso) que corresponde a una Venta, para
 * que el EERR y Contabilidad → Ingresos se completen solos sin que alguien
 * tenga que volver a tipear cada venta a mano (ver EERRTab/MovimientoContableTab).
 * "estadoPago" sin definir siempre significó "pagado al momento" en los
 * flujos existentes (ver OperadorResult), así que solo "pendiente"/"abono50"
 * cuentan como no cobrado todavía.
 * Devuelve null si el precio quedó en $0 (cupón/descuento de 100%): no hubo
 * ingreso real que registrar en Contabilidad, así que no corresponde crear el
 * movimiento (ver pedirPago en useIngresoActions/usePlanActions/
 * useOperadorNotFoundResult, que por el mismo motivo tampoco piden medio de
 * pago cuando el monto es $0). */
export function movimientoContableDesdeVenta(venta: {
  id: string;
  tipo: string;
  precio: number;
  fecha: string;
  patente: string;
  nombre: string;
  metodoPago?: string | null;
  estadoPago?: string | null;
  creadoPor?: string | null;
}): MovimientoContable | null {
  if (venta.precio <= 0) return null;
  const pagado = venta.estadoPago !== "pendiente" && venta.estadoPago !== "abono50";
  return {
    id: idMovimientoContableDeVenta(venta.id),
    tipo: "ingreso",
    fecha: venta.fecha,
    // La venta de productos va sin patente (no hay auto) y a su propio canal.
    descripcion: venta.patente ? `${venta.tipo} – ${venta.nombre} (${venta.patente})` : `${venta.tipo} – ${venta.nombre}`,
    categoria: venta.tipo === TIPO_VENTA_PRODUCTOS ? CANAL_INGRESO_PRODUCTOS : CANAL_INGRESO_TUNEL,
    contraparte: venta.nombre,
    monto: venta.precio,
    estado: pagado ? "pagado" : "pendiente",
    metodoPago: pagado ? (venta.metodoPago as MovimientoContable["metodoPago"]) || undefined : undefined,
    creadoEn: new Date().toISOString(),
    creadoPor: venta.creadoPor || undefined,
    ventaId: venta.id,
  };
}

/** Asiento contable del reembolso a la tarjeta (ver reembolsarVentaTarjeta en
 * @/lib/pagos): ingreso de monto NEGATIVO en el mismo canal que la venta
 * original, igual que las devoluciones del POS (ver armarDevolucionPos) — la
 * devolución deshace venta, no es un gasto. `reembolso` es el contra-asiento
 * en `ventas` (precio negativo, fecha de hoy); el id sale de él, así que es
 * uno solo por reembolso. `categoriaOriginal` es la del asiento de la venta
 * original si existe (alguien pudo reclasificarlo); si no, el canal que
 * movimientoContableDesdeVenta le habría dado. */
export function movimientoContableDeReembolso(
  reembolso: { id: string; precio: number; fecha: string; patente: string; nombre: string; creadoPor?: string | null },
  original: { tipo: string },
  categoriaOriginal?: string | null
): MovimientoContable {
  return {
    id: idMovimientoContableDeVenta(reembolso.id),
    tipo: "ingreso",
    fecha: reembolso.fecha,
    descripcion: reembolso.patente
      ? `Reembolso de ${original.tipo} – ${reembolso.nombre} (${reembolso.patente})`
      : `Reembolso de ${original.tipo} – ${reembolso.nombre}`,
    categoria: categoriaOriginal || (original.tipo === TIPO_VENTA_PRODUCTOS ? CANAL_INGRESO_PRODUCTOS : CANAL_INGRESO_TUNEL),
    contraparte: reembolso.nombre,
    monto: reembolso.precio,
    estado: "pagado",
    metodoPago: "tarjeta",
    creadoEn: reembolso.fecha,
    creadoPor: reembolso.creadoPor || undefined,
    ventaId: reembolso.id,
  };
}

export function esEstadoPagadoEgreso(estado: string): boolean {
  return (
    estado === "pagado_cc" ||
    estado === "pagado_efectivo" ||
    estado === "pagado_fondo_rendir" ||
    estado === "pagado_caja_chica"
  );
}

/** Lo que un gasto le cuesta de verdad al negocio: el monto menos el IVA que se
 * recupera. Solo la factura da ese crédito; una boleta, un sueldo o un arriendo
 * sin factura cuestan el total. El IVA sale de la nota con que se graban los
 * egresos de Facturas de compra y de Fabricación (así una factura con parte
 * exenta descuenta solo lo suyo); una factura anotada a mano no lo dice y se
 * toma como afecta completa, porque el formulario pide el monto con IVA.
 * El signo es el del monto: una nota de crédito va en negativo. */
export function gastoSinIva(m: Pick<MovimientoContable, "monto" | "tipoDocumento" | "notas">): number {
  if (m.tipoDocumento !== "Factura") return m.monto;
  // Solo los dos formatos que escribe la app: en una nota libre, "IVA 19%" no
  // son 19 pesos.
  const anotado = m.notas?.match(/(?:, exento \d+, |neto \$[\d.]+ \+ )IVA \$?([\d.]+)/);
  if (!anotado) return m.monto / 1.19;
  const iva = Number(anotado[1].replace(/\./g, ""));
  // Nota editada a mano o monto corregido después: un IVA mayor que el 19% del
  // neto no puede ser de este monto.
  if (!Number.isFinite(iva) || iva > Math.abs(m.monto) - Math.abs(m.monto) / 1.19 + 2) return m.monto / 1.19;
  return m.monto - Math.sign(m.monto) * iva;
}

/** Variación porcentual del primer al último periodo de una serie del EERR,
 * sobre el valor inicial. `null` cuando no hay base de comparación (un solo
 * periodo, o el primero en $0: crecer desde cero no tiene porcentaje). */
export function variacionPorcentual(serie: number[]): number | null {
  const a = serie[0];
  const b = serie[serie.length - 1];
  if (serie.length < 2 || !a) return null;
  return ((b - a) / Math.abs(a)) * 100;
}

/** Fecha en que la plata efectivamente se movió (base caja), o null si el
 * movimiento sigue devengado pero sin cobrar/pagar — es lo que separa el
 * Flujo de Caja del EERR (ver EERRTab con `caja`): una venta a 60 días ya
 * está registrada como ingreso, pero recién entra al flujo el día que se
 * cobra.
 * Cae de vuelta a `fecha` cuando no hay `fechaPago`: pasa con lo que se
 * registra pagado al momento (el túnel, que es la mayoría) y con las filas
 * cobradas antes de que se empezara a guardar la fecha de cobro. */
export function fechaEfectiva(m: MovimientoContable): string | null {
  const pagado = m.tipo === "egreso" ? esEstadoPagadoEgreso(m.estado) : m.estado === "pagado";
  return pagado ? m.fechaPago || m.fecha : null;
}
