import type { Formula, LoteMateriaPrima, MateriaDeFabrica, MateriaPrima, Presentacion, RecepcionFabrica, RecepcionFabricaLinea } from "@/types";

/** Cantidades de materia prima con 3 decimales (ml/g si la unidad es L/kg). */
export function redondearCantidad(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export const SIN_CATEGORIA = "Sin categoría";

/** Proveedor que somos nosotros (marca propia). Fabricación solo suma stock a
 * productos/insumos de este proveedor. Se crea con scripts/sql/crear-proveedor-zuper.sql. */
export const PROVEEDOR_ZUPER_ID = "prov-zuper";

export function esDeZuper(item: { proveedorId?: string | null }): boolean {
  return item.proveedorId === PROVEEDOR_ZUPER_ID;
}

/** Orden de categorías en todas las pestañas: alfabético, "Sin categoría" al final. */
export function compararCategoria(a: string, b: string): number {
  if (a === b) return 0;
  if (a === SIN_CATEGORIA) return 1;
  if (b === SIN_CATEGORIA) return -1;
  return a.localeCompare(b);
}

/** Cuánto de cada materia prima lleva UNA unidad por la mezcla (% del volumen, en L o kg por litro). */
function requerimientoMezcla(p: Presentacion, formula: Formula): Map<string, number> {
  const req = new Map<string, number>();
  const litros = p.mlPorUnidad / 1000;
  for (const c of formula.componentes) {
    if (c.cantidadPorUnidad !== undefined) continue;
    req.set(c.materiaPrimaId, (req.get(c.materiaPrimaId) ?? 0) + litros * (c.porcentaje / 100));
  }
  return req;
}

/** Cuánto de cada envase (u otro ítem fijo) lleva UNA unidad: los ítems por
 * unidad de la fórmula más los de la presentación. */
function requerimientoEnvases(p: Presentacion, formula: Formula): Map<string, number> {
  const req = new Map<string, number>();
  for (const c of formula.componentes) {
    if (c.cantidadPorUnidad !== undefined) req.set(c.materiaPrimaId, (req.get(c.materiaPrimaId) ?? 0) + c.cantidadPorUnidad);
  }
  for (const c of p.componentes) req.set(c.materiaPrimaId, (req.get(c.materiaPrimaId) ?? 0) + c.cantidadPorUnidad);
  return req;
}

/** Cuánto de cada materia prima lleva UNA unidad de la presentación: la
 * mezcla + los envases fijos. */
export function requerimientoPorUnidad(p: Presentacion, formula: Formula): Map<string, number> {
  const req = requerimientoMezcla(p, formula);
  for (const [id, cantidad] of requerimientoEnvases(p, formula)) req.set(id, (req.get(id) ?? 0) + cantidad);
  return req;
}

/** Flete prorrateado por unidad de la materia prima (0 sin flete). */
export function fletePorUnidad(mp: Pick<MateriaPrima, "fleteTotal" | "fleteCantidad">): number {
  return mp.fleteTotal && mp.fleteCantidad ? mp.fleteTotal / mp.fleteCantidad : 0;
}

/** Valor neto de compra más el flete prorrateado, por unidad. undefined sin valor de compra. */
export function costoCompraConFlete(mp: Pick<MateriaPrima, "precioCompra" | "fleteTotal" | "fleteCantidad">): number | undefined {
  return mp.precioCompra === undefined ? undefined : mp.precioCompra + fletePorUnidad(mp);
}

/** Costo de un producto usado en una unidad (mezcla o envase), sin redondear. */
export interface CostoComponente {
  materiaPrimaId: string;
  parte: "mezcla" | "envase";
  /** En la unidad de la materia prima (L, kg, un, hr). */
  cantidad: number;
  costo: number;
  /** No alcanza lo nuestro y no hay precio de fábrica ni de compra: costo incompleto. */
  sinPrecio: boolean;
}

/** Costo estimado de una unidad con los lotes y precios de hoy: lo nuestro
 * sale de los lotes en orden FIFO; lo que falta se valoriza al costo de la
 * ficha (valor neto de compra + flete prorrateado) si lo tiene, aunque la
 * ponga la fábrica, y si no, al precio de la fábrica. Es una referencia; el
 * costo real queda en cada recepción (ahí lo de la fábrica se cobra a su precio). `sinPrecio` = a alguna materia prima le falta costo (incompleto).
 * `detalle` trae el costo de cada producto usado. */
export function costoEstimadoPorUnidad(p: Presentacion, formula: Formula, materias: MateriaPrima[], lotes: LoteMateriaPrima[]) {
  const mpPorId = new Map(materias.map((m) => [m.id, m]));
  const detalle: CostoComponente[] = [];
  const costear = (req: Map<string, number>, parte: CostoComponente["parte"]) => {
    for (const [id, cantidad] of req) {
      const mp = mpPorId.get(id);
      const linea: CostoComponente = { materiaPrimaId: id, parte, cantidad, costo: 0, sinPrecio: false };
      detalle.push(linea);
      if (mp?.tipo === "mano_obra") {
        if (mp.costoManoObra === undefined) linea.sinPrecio = true;
        else linea.costo = cantidad * mp.costoManoObra;
        continue;
      }
      let pendiente = cantidad;
      for (const l of lotes) {
        if (pendiente <= 0) break;
        if (l.materiaPrimaId !== id || l.restante <= 0) continue;
        const toma = Math.min(l.restante, pendiente);
        linea.costo += toma * l.costoUnitario;
        pendiente -= toma;
      }
      if (pendiente > 1e-9) {
        const precio = (mp ? costoCompraConFlete(mp) : undefined) ?? mp?.precioFabrica;
        if (precio === undefined) linea.sinPrecio = true;
        else linea.costo += pendiente * precio;
      }
    }
  };
  costear(requerimientoMezcla(p, formula), "mezcla");
  costear(requerimientoEnvases(p, formula), "envase");
  const suma = (parte: CostoComponente["parte"]) => Math.round(detalle.filter((d) => d.parte === parte).reduce((s, d) => s + d.costo, 0));
  const mezcla = suma("mezcla");
  const envases = suma("envase");
  return {
    maquila: p.maquilaPorUnidad,
    mezcla,
    envases,
    materias: mezcla + envases,
    total: p.maquilaPorUnidad + mezcla + envases,
    sinPrecio: detalle.some((d) => d.sinPrecio),
    detalle,
  };
}

/** Costo estimado de 1 litro de la mezcla (sin envases ni maquila), con el
 * detalle por producto; aparte, los ítems por unidad de la fórmula. */
export function costoMezclaPorLitro(formula: Formula, materias: MateriaPrima[], lotes: LoteMateriaPrima[]) {
  const litro: Presentacion = { id: "", formulaId: formula.id, mlPorUnidad: 1000, maquilaPorUnidad: 0, activa: true, componentes: [] };
  const c = costoEstimadoPorUnidad(litro, formula, materias, lotes);
  const detalle = c.detalle.filter((d) => d.parte === "mezcla");
  const items = c.detalle.filter((d) => d.parte === "envase");
  return {
    total: c.mezcla,
    sinPrecio: detalle.some((d) => d.sinPrecio),
    detalle,
    items,
    totalItems: c.envases,
    itemsSinPrecio: items.some((d) => d.sinPrecio),
  };
}

/** Una fila de la planilla "Productos terminados": una por presentación. */
export interface FilaProductoTerminado {
  presentacionId: string;
  categoria: string;
  formula: string;
  destino: "tienda" | "insumo";
  nombre: string;
  mlPorUnidad: number;
  activa: boolean;
  stock: number;
  /** Otras presentaciones que suman al mismo producto o insumo: el stock es
   * uno solo y se repite en cada fila, no se suma. */
  stockCompartidoCon: number;
  /** Costo estimado hoy (neto): lote FIFO más antiguo o precio de fábrica. */
  mezcla: number;
  envases: number;
  maquila: number;
  costo: number;
  sinPrecio: boolean;
  /** Costo real (neto) de la última recepción de esta presentación. */
  ultimoCostoReal?: number;
  ultimaRecepcion?: string;
  /** Solo productos de la tienda: precio con IVA, su neto y el margen sobre
   * el neto. Sin margen si el costo está incompleto (`sinPrecio`): un margen
   * calculado con costo de menos se leería como sano. */
  precioVenta?: number;
  precioNeto?: number;
  margen?: number;
  margenPct?: number;
}

export function filasProductosTerminados(input: {
  presentaciones: Presentacion[];
  formulas: Formula[];
  materias: MateriaPrima[];
  lotes: LoteMateriaPrima[];
  /** Del más nuevo al más antiguo. */
  recepciones: RecepcionFabrica[];
  productos: { id: string; detalle: string; valorVenta: number; stock: number }[];
  insumos: { id: string; nombre: string; stock: number }[];
}): FilaProductoTerminado[] {
  const formulaPorId = new Map(input.formulas.map((f) => [f.id, f]));
  const productoPorId = new Map(input.productos.map((x) => [x.id, x]));
  const insumoPorId = new Map(input.insumos.map((x) => [x.id, x]));
  // Última recepción de cada presentación, sumando todas sus líneas en esa
  // recepción (puede venir en más de una línea).
  const ultimoReal = new Map<string, { fecha: string; costo: number; unidades: number }>();
  for (const r of input.recepciones) {
    const enEsta = new Map<string, { costo: number; unidades: number }>();
    for (const l of r.lineas) {
      if (!l.presentacionId || ultimoReal.has(l.presentacionId)) continue;
      const acc = enEsta.get(l.presentacionId) ?? { costo: 0, unidades: 0 };
      acc.costo += l.maquila + l.materiasFabrica + l.propias;
      acc.unidades += l.unidades;
      enEsta.set(l.presentacionId, acc);
    }
    for (const [id, acc] of enEsta) if (acc.unidades > 0) ultimoReal.set(id, { fecha: r.fecha, ...acc });
  }
  const destinoDe = (p: Presentacion) => (p.productoId ? `p:${p.productoId}` : `i:${p.insumoId}`);
  const porDestino = new Map<string, number>();
  for (const p of input.presentaciones) if (formulaPorId.has(p.formulaId)) porDestino.set(destinoDe(p), (porDestino.get(destinoDe(p)) ?? 0) + 1);
  const filas: FilaProductoTerminado[] = [];
  for (const p of input.presentaciones) {
    const formula = formulaPorId.get(p.formulaId);
    if (!formula) continue;
    const producto = p.productoId ? productoPorId.get(p.productoId) : undefined;
    const insumo = p.insumoId ? insumoPorId.get(p.insumoId) : undefined;
    const costo = costoEstimadoPorUnidad(p, formula, input.materias, input.lotes);
    const real = ultimoReal.get(p.id);
    const fila: FilaProductoTerminado = {
      presentacionId: p.id,
      categoria: formula.categoria || SIN_CATEGORIA,
      formula: formula.nombre,
      destino: p.productoId ? "tienda" : "insumo",
      nombre: producto?.detalle ?? insumo?.nombre ?? "(borrado)",
      mlPorUnidad: p.mlPorUnidad,
      activa: p.activa,
      stock: producto?.stock ?? insumo?.stock ?? 0,
      stockCompartidoCon: (porDestino.get(destinoDe(p)) ?? 1) - 1,
      mezcla: costo.mezcla,
      envases: costo.envases,
      maquila: costo.maquila,
      costo: costo.total,
      sinPrecio: costo.sinPrecio,
      ultimoCostoReal: real ? Math.round(real.costo / real.unidades) : undefined,
      ultimaRecepcion: real?.fecha,
    };
    if (producto && producto.valorVenta > 0) {
      // valorVenta se ingresa neto en la ficha; el POS cobra neto × 1,19.
      const neto = producto.valorVenta;
      fila.precioVenta = Math.round(neto * 1.19);
      fila.precioNeto = neto;
      if (!costo.sinPrecio) {
        fila.margen = neto - costo.total;
        fila.margenPct = Math.round(((neto - costo.total) / neto) * 1000) / 10;
      }
    }
    filas.push(fila);
  }
  return filas.sort((a, b) => compararCategoria(a.categoria, b.categoria) || a.nombre.localeCompare(b.nombre));
}

export interface LineaRecepcionInput {
  presentacionId: string;
  unidades: number;
}

/** Lo que sale de un lote nuestro para una recepción. */
export interface ConsumoLote {
  loteId: string;
  materiaPrimaId: string;
  cantidad: number;
  costoUnitario: number;
}

export interface Faltante {
  materiaPrimaId: string;
  nombre: string;
  unidad: string;
  falta: number;
}

/** Por materia prima: cuánto sale de lo nuestro y cuánto pone la fábrica. */
export interface UsoMateriaPrima {
  materiaPrimaId: string;
  propia: number;
  fabrica: number;
}

export interface RecepcionCalculada {
  lineas: RecepcionFabricaLinea[];
  consumos: ConsumoLote[];
  usos: UsoMateriaPrima[];
  faltantes: Faltante[];
  /** Lo que pone la fábrica, por materia prima (cantidad, precio y monto neto). */
  deFabrica: MateriaDeFabrica[];
  totalMaquila: number;
  totalMateriasFabrica: number;
  totalPropias: number;
}

/** La fábrica (la química) solo pone materias primas a granel: frascos,
 * envases y demás insumos son siempre nuestros, aunque tengan precio de fábrica. */
export function fabricaLaPone(mp: Pick<MateriaPrima, "tipo" | "precioFabrica">): boolean {
  return mp.tipo === "materia_prima" && mp.precioFabrica !== undefined;
}

/** Arma una recepción. Por cada materia prima se consume primero lo nuestro,
 * del lote más antiguo (FIFO); lo que falta lo pone la fábrica a su precio.
 * Si la fábrica no la pone (ver fabricaLaPone), queda en `faltantes` y no se debe guardar.
 * Igual para Recepciones y Fabricación: en las dos la química completa lo que
 * falta y cobra la maquila de cada presentación.
 * `lotes` deben venir del más antiguo al más nuevo. */
export function calcularRecepcion(
  input: LineaRecepcionInput[],
  presentaciones: Presentacion[],
  formulas: Formula[],
  materias: MateriaPrima[],
  lotes: LoteMateriaPrima[],
  destinos: { productos: { id: string; detalle: string }[]; insumos: { id: string; nombre: string }[] }
): RecepcionCalculada | { error: string } {
  const presPorId = new Map(presentaciones.map((p) => [p.id, p]));
  const formulaPorId = new Map(formulas.map((f) => [f.id, f]));
  const mpPorId = new Map(materias.map((m) => [m.id, m]));
  // Copia: el cálculo va descontando saldo a medida que avanza por las líneas.
  const saldo = lotes.filter((l) => l.restante > 0).map((l) => ({ ...l }));

  const lineas: RecepcionFabricaLinea[] = [];
  const consumos = new Map<string, ConsumoLote>();
  const usos = new Map<string, UsoMateriaPrima>();
  const faltan = new Map<string, number>();

  for (const l of input) {
    const p = presPorId.get(l.presentacionId);
    if (!p) return { error: "Una de las presentaciones ya no existe" };
    const formula = formulaPorId.get(p.formulaId);
    if (!formula) return { error: "La fórmula de una presentación ya no existe" };
    const nombre = p.productoId
      ? destinos.productos.find((x) => x.id === p.productoId)?.detalle
      : destinos.insumos.find((x) => x.id === p.insumoId)?.nombre;
    if (!nombre) return { error: "El producto o insumo de una presentación ya no existe" };
    if (!(l.unidades > 0)) return { error: `Indica las unidades de ${nombre}` };
    if (p.productoId && !Number.isInteger(l.unidades)) return { error: `${nombre} va en unidades enteras` };

    let materiasFabrica = 0;
    let propias = 0;
    for (const [mpId, porUnidad] of requerimientoPorUnidad(p, formula)) {
      const mp = mpPorId.get(mpId);
      if (!mp) return { error: `La fórmula de ${nombre} usa una materia prima que ya no existe` };
      let pendiente = redondearCantidad(porUnidad * l.unidades);
      const uso = usos.get(mpId) ?? { materiaPrimaId: mpId, propia: 0, fabrica: 0 };
      // Mano de obra: inagotable, no hay lotes que descontar ni faltante.
      if (mp.tipo === "mano_obra") {
        propias += pendiente * (mp.costoManoObra ?? 0);
        uso.propia = redondearCantidad(uso.propia + pendiente);
        usos.set(mpId, uso);
        continue;
      }
      for (const lote of saldo) {
        if (pendiente <= 0) break;
        if (lote.materiaPrimaId !== mpId || lote.restante <= 0) continue;
        const toma = redondearCantidad(Math.min(lote.restante, pendiente));
        lote.restante = redondearCantidad(lote.restante - toma);
        pendiente = redondearCantidad(pendiente - toma);
        propias += toma * lote.costoUnitario;
        uso.propia = redondearCantidad(uso.propia + toma);
        const c = consumos.get(lote.id) ?? { loteId: lote.id, materiaPrimaId: mpId, cantidad: 0, costoUnitario: lote.costoUnitario };
        c.cantidad = redondearCantidad(c.cantidad + toma);
        consumos.set(lote.id, c);
      }
      if (pendiente > 0) {
        if (!fabricaLaPone(mp)) faltan.set(mpId, redondearCantidad((faltan.get(mpId) ?? 0) + pendiente));
        else {
          // Es lo que se le paga a la química: siempre su precio, aunque la ficha tenga costo de compra.
          materiasFabrica += pendiente * mp.precioFabrica!;
          uso.fabrica = redondearCantidad(uso.fabrica + pendiente);
        }
      }
      usos.set(mpId, uso);
    }
    lineas.push({
      presentacionId: p.id,
      productoId: p.productoId,
      insumoId: p.insumoId,
      nombre,
      unidades: l.unidades,
      maquila: Math.round(l.unidades * p.maquilaPorUnidad),
      materiasFabrica: Math.round(materiasFabrica),
      propias: Math.round(propias),
    });
  }

  return {
    lineas,
    consumos: [...consumos.values()],
    usos: [...usos.values()],
    faltantes: [...faltan].map(([id, falta]) => {
      const mp = mpPorId.get(id)!;
      return { materiaPrimaId: id, nombre: mp.nombre, unidad: mp.unidad, falta };
    }),
    deFabrica: [...usos.values()]
      .filter((u) => u.fabrica > 0)
      .map((u) => {
        const mp = mpPorId.get(u.materiaPrimaId)!;
        const precioUnitario = mp.precioFabrica ?? 0;
        return { materiaPrimaId: mp.id, nombre: mp.nombre, unidad: mp.unidad, cantidad: u.fabrica, precioUnitario, monto: Math.round(u.fabrica * precioUnitario) };
      }),
    totalMaquila: lineas.reduce((s, l) => s + l.maquila, 0),
    totalMateriasFabrica: lineas.reduce((s, l) => s + l.materiasFabrica, 0),
    totalPropias: lineas.reduce((s, l) => s + l.propias, 0),
  };
}

/** Algo nuestro que se usó: un lote, un movimiento de consumo o mano de obra. */
export interface ConsumoNuestro {
  materiaPrimaId: string;
  cantidad: number;
  costoUnitario: number;
}

/** Junta por materia prima lo nuestro que se usó: cantidad y costo neto. */
export function usoDeLoNuestro(consumos: ConsumoNuestro[]): { materiaPrimaId: string; cantidad: number; monto: number }[] {
  const porId = new Map<string, { materiaPrimaId: string; cantidad: number; monto: number }>();
  for (const c of consumos) {
    if (!(c.cantidad > 0)) continue;
    const acc = porId.get(c.materiaPrimaId) ?? { materiaPrimaId: c.materiaPrimaId, cantidad: 0, monto: 0 };
    acc.cantidad = redondearCantidad(acc.cantidad + c.cantidad);
    acc.monto += c.cantidad * c.costoUnitario;
    porId.set(c.materiaPrimaId, acc);
  }
  return [...porId.values()].map((u) => ({ ...u, monto: Math.round(u.monto) }));
}

/** Una materia prima en la cuenta con la química: cuánto entregó y cuánto se le debe. */
export interface FilaCuentaQuimicaMateria {
  clave: string;
  materiaPrimaId?: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  /** Neto. */
  monto: number;
  /** Neto por unidad: monto / cantidad (si el precio cambió entre recepciones, es el promedio). */
  precioPromedio: number;
}

export interface FilaCuentaQuimicaProducto {
  nombre: string;
  unidades: number;
  /** Neto. */
  maquila: number;
}

export interface ResumenCuentaQuimica {
  recepciones: number;
  materias: FilaCuentaQuimicaMateria[];
  productos: FilaCuentaQuimicaProducto[];
  /** Insumos que puso la química en recepciones sin detalle por materia prima (anteriores a guardarlo). */
  sinDetalle: number;
  recepcionesSinDetalle: number;
  /** Diferencia entre el total facturado (redondeado por línea) y la suma del detalle. */
  redondeo: number;
  totalMaquila: number;
  totalInsumos: number;
  neto: number;
  iva: number;
  total: number;
}

/** Entra en la cuenta con la química: toda recepción, y las fabricaciones con
 * algo que cobrar. Las fabricaciones anteriores a que la química completara
 * faltantes (`propia` sin maquila ni insumos de la química) no le deben nada. */
export function conCargoQuimica(r: RecepcionFabrica): boolean {
  return !r.propia || r.totalMaquila + r.totalMateriasFabrica > 0;
}

/** Resumen de lo que se le debe a la química (la fábrica) por un conjunto de
 * recepciones: insumos que puso cuando no alcanzó lo nuestro, por materia
 * prima, y maquila, por producto. Lo nuestro (incluidos frascos y envases) no
 * entra. Cuentan las de Recepciones y las de Fabricación con cargo de la
 * química (ver conCargoQuimica). */
export function resumenCuentaQuimica(recepciones: RecepcionFabrica[]): ResumenCuentaQuimica {
  const deLaFabrica = recepciones.filter(conCargoQuimica);
  const materias = new Map<string, FilaCuentaQuimicaMateria>();
  const productos = new Map<string, FilaCuentaQuimicaProducto>();
  let sinDetalle = 0;
  let recepcionesSinDetalle = 0;
  let sumaDetalle = 0;
  for (const r of deLaFabrica) {
    if (r.totalMateriasFabrica > 0 && r.deFabrica.length === 0) {
      sinDetalle += r.totalMateriasFabrica;
      recepcionesSinDetalle++;
    } else {
      for (const d of r.deFabrica) {
        const clave = d.materiaPrimaId ?? `nombre:${d.nombre}|${d.unidad}`;
        const acc = materias.get(clave) ?? { clave, materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, unidad: d.unidad, cantidad: 0, monto: 0, precioPromedio: 0 };
        acc.cantidad = redondearCantidad(acc.cantidad + d.cantidad);
        acc.monto += d.monto;
        materias.set(clave, acc);
        sumaDetalle += d.monto;
      }
    }
    for (const l of r.lineas) {
      if (!(l.maquila > 0)) continue;
      const clave = l.presentacionId ?? l.nombre;
      const acc = productos.get(clave) ?? { nombre: l.nombre, unidades: 0, maquila: 0 };
      acc.unidades += l.unidades;
      acc.maquila += l.maquila;
      productos.set(clave, acc);
    }
  }
  const totalMaquila = deLaFabrica.reduce((s, r) => s + r.totalMaquila, 0);
  const totalInsumos = deLaFabrica.reduce((s, r) => s + r.totalMateriasFabrica, 0);
  const { neto, iva, total } = totalesConIva(totalMaquila, totalInsumos);
  return {
    recepciones: deLaFabrica.length,
    materias: [...materias.values()]
      .map((m) => ({ ...m, precioPromedio: m.cantidad > 0 ? Math.round(m.monto / m.cantidad) : 0 }))
      .sort((a, b) => b.monto - a.monto || a.nombre.localeCompare(b.nombre)),
    productos: [...productos.values()].sort((a, b) => b.maquila - a.maquila || a.nombre.localeCompare(b.nombre)),
    sinDetalle,
    recepcionesSinDetalle,
    redondeo: totalInsumos - sinDetalle - sumaDetalle,
    totalMaquila,
    totalInsumos,
    neto,
    iva,
    total,
  };
}

/** Saca `cantidad` de los lotes FIFO (para un ajuste negativo). Devuelve qué
 * sale de cada lote, o null si no alcanza. */
export function consumirFifo(lotes: LoteMateriaPrima[], cantidad: number): ConsumoLote[] | null {
  let pendiente = redondearCantidad(cantidad);
  const out: ConsumoLote[] = [];
  for (const l of lotes) {
    if (pendiente <= 0) break;
    if (l.restante <= 0) continue;
    const toma = redondearCantidad(Math.min(l.restante, pendiente));
    out.push({ loteId: l.id, materiaPrimaId: l.materiaPrimaId, cantidad: toma, costoUnitario: l.costoUnitario });
    pendiente = redondearCantidad(pendiente - toma);
  }
  return pendiente > 0 ? null : out;
}

/** La maquila y los precios de la fábrica son NETOS; la factura (y el egreso
 * en Contabilidad, que siempre va bruto) lleva IVA encima. */
export function totalesConIva(totalMaquila: number, totalMateriasFabrica: number) {
  const neto = totalMaquila + totalMateriasFabrica;
  const iva = Math.round(neto * 0.19);
  return { neto, iva, total: neto + iva };
}

/** Problemas de una mezcla antes de guardarla (lista vacía = válida). */
export function validarFormula(formula: Formula): string[] {
  const errores: string[] = [];
  if (!formula.nombre.trim()) errores.push("Falta el nombre de la fórmula");
  const ids = new Set<string>();
  let suma = 0;
  for (const c of formula.componentes) {
    if (!c.materiaPrimaId) errores.push("Hay un componente sin materia prima");
    else if (ids.has(c.materiaPrimaId)) errores.push("Una materia prima está repetida en la fórmula");
    ids.add(c.materiaPrimaId);
    if (c.cantidadPorUnidad !== undefined) {
      if (!(c.cantidadPorUnidad > 0)) errores.push("Cada insumo o mano de obra necesita una cantidad por unidad mayor a 0");
      continue;
    }
    if (!(c.porcentaje > 0)) errores.push("Cada componente necesita un % mayor a 0");
    suma += c.porcentaje || 0;
  }
  if (suma > 100.0001) errores.push(`Los componentes suman ${redondearCantidad(suma)}%: no pueden pasar de 100%`);
  return errores;
}

export function validarPresentacion(p: Presentacion): string[] {
  const errores: string[] = [];
  if (!p.productoId === !p.insumoId) errores.push("Elige el producto o el insumo al que suma stock");
  if (!(p.mlPorUnidad > 0)) errores.push("Indica el formato (ml por unidad)");
  if (p.maquilaPorUnidad < 0) errores.push("La maquila no puede ser negativa");
  const ids = new Set<string>();
  for (const c of p.componentes) {
    if (!c.materiaPrimaId) errores.push("Hay un envase sin elegir");
    else if (ids.has(c.materiaPrimaId)) errores.push("Un envase está repetido");
    ids.add(c.materiaPrimaId);
    if (!(c.cantidadPorUnidad > 0)) errores.push("Cada envase necesita una cantidad por unidad mayor a 0");
  }
  return errores;
}
