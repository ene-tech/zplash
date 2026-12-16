// Fabricación por maquila (ver src/db/schema/inventario/fabricacion.ts).
// Una Formula es la mezcla (en %); cada Presentacion es un formato de esa
// mezcla (20 L, 500 ml…) que suma stock a un Producto del POS o a un Insumo.
// Las materias primas son mixtas: primero se usa lo nuestro (lotes, costo
// FIFO) y lo que falta lo pone la fábrica a `precioFabrica`.
/** Materia prima (fragancia, alcohol…) e insumo (frascos, etiquetas…) se
 * comportan igual, con stock y lotes FIFO; la separación es para ordenar.
 * La mano de obra es inagotable: sin stock ni lotes, solo un costo por
 * unidad (hora o unidad producida) que suma a lo nuestro. */
export type TipoMateriaPrima = "materia_prima" | "insumo" | "mano_obra";

export interface MateriaPrima {
  id: string;
  nombre: string;
  tipo: TipoMateriaPrima;
  /** Solo mano de obra: costo neto por `unidad`. */
  costoManoObra?: number;
  unidad: string;
  /** Cuánto trae el envase en que se compra, en `unidad` (un bidón de
   * 5.000 ml = 5 L; una caja de 100 frascos = 100 un). Opcional. */
  formatoCompra?: number;
  /** Neto por unidad. undefined = la fábrica no la pone. */
  precioFabrica?: number;
  /** Lo que nos cuesta comprarla, neto por `unidad` (ej. valor del litro).
   * Solo precarga el costo de las compras; el costo real queda en el lote. */
  precioCompra?: number;
  /** Flete del transporte: costo total neto y cantidad transportada (en
   * `unidad`). Se prorratea: flete por unidad = fleteTotal / fleteCantidad. */
  fleteTotal?: number;
  fleteCantidad?: number;
  /** Lo nuestro guardado en la fábrica (suma de lotes). */
  stock: number;
  stockMin: number;
  activa: boolean;
}

export interface LoteMateriaPrima {
  id: string;
  materiaPrimaId: string;
  fecha: string;
  cantidad: number;
  restante: number;
  costoUnitario: number;
  notas?: string;
}

export interface FormulaComponente {
  id: string;
  materiaPrimaId: string;
  /** % del volumen de la mezcla (0 si es un ítem por unidad). */
  porcentaje: number;
  /** Insumo o mano de obra: cantidad por unidad producida (1 frasco, 0,05 hr),
   * se suma a todas las presentaciones de la fórmula. Sin valor = mezcla en %. */
  cantidadPorUnidad?: number;
}

export interface Formula {
  id: string;
  nombre: string;
  /** Texto libre para agrupar en pantalla. */
  categoria?: string;
  notas?: string;
  componentes: FormulaComponente[];
}

export interface PresentacionComponente {
  id: string;
  materiaPrimaId: string;
  cantidadPorUnidad: number;
}

export interface Presentacion {
  id: string;
  formulaId: string;
  productoId?: string;
  insumoId?: string;
  mlPorUnidad: number;
  maquilaPorUnidad: number;
  activa: boolean;
  /** Envases y otros ítems fijos por unidad. */
  componentes: PresentacionComponente[];
}

export interface RecepcionFabricaLinea {
  presentacionId?: string;
  productoId?: string;
  insumoId?: string;
  nombre: string;
  unidades: number;
  maquila: number;
  materiasFabrica: number;
  /** Costo FIFO de lo nuestro consumido en esta línea. */
  propias: number;
}

/** Lo que puso la fábrica (la química) de una materia prima en una
 * recepción, porque no alcanzó lo nuestro. Neto, congelado al recibir. */
export interface MateriaDeFabrica {
  materiaPrimaId?: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  precioUnitario: number;
  monto: number;
}

export interface RecepcionFabrica {
  id: string;
  fecha: string;
  proveedorId?: string;
  numeroDocumento?: string;
  totalMaquila: number;
  totalMateriasFabrica: number;
  totalPropias: number;
  /** Registrada en la pestaña Fabricación (la química completa faltantes y
   * cobra maquila igual que en una recepción; las antiguas no tienen cargo). */
  propia: boolean;
  movimientoContableId?: string;
  notas?: string;
  creadoPor?: string;
  lineas: RecepcionFabricaLinea[];
  /** Detalle de `totalMateriasFabrica` por materia prima. Vacío en las
   * recepciones registradas antes de guardar este detalle. */
  deFabrica: MateriaDeFabrica[];
}

export type TipoMovimientoMateriaPrima = "compra" | "consumo" | "ajuste";

export interface MovimientoMateriaPrima {
  id: string;
  materiaPrimaId: string;
  loteId?: string;
  fecha: string;
  tipo: TipoMovimientoMateriaPrima;
  /** Con signo: positivo entra, negativo sale. */
  cantidad: number;
  costoUnitario: number;
  recepcionId?: string;
  notas?: string;
  creadoPor?: string;
}

export interface DatosFabricacion {
  materiasPrimas: MateriaPrima[];
  /** Solo lotes con saldo, del más antiguo al más nuevo. */
  lotes: LoteMateriaPrima[];
  formulas: Formula[];
  presentaciones: Presentacion[];
  recepciones: RecepcionFabrica[];
  movimientos: MovimientoMateriaPrima[];
}
