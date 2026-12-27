import { describe, expect, it } from "vitest";
import type { Formula, LoteMateriaPrima, MateriaPrima, Presentacion, RecepcionFabrica } from "@/types";
import { calcularRecepcion, compararCategoria, consumirFifo, costoEstimadoPorUnidad, costoMezclaPorLitro, filasProductosTerminados, resumenCuentaQuimica, totalesConIva, usoDeLoNuestro, validarFormula, validarPresentacion } from "./fabricacion";

const mp = (id: string, precioFabrica?: number, unidad = "L"): MateriaPrima => ({
  id,
  nombre: id,
  tipo: "materia_prima",
  unidad,
  precioFabrica,
  stock: 0,
  stockMin: 0,
  activa: true,
});
const lote = (id: string, materiaPrimaId: string, restante: number, costoUnitario: number): LoteMateriaPrima => ({
  id,
  materiaPrimaId,
  fecha: "2026-10-01",
  cantidad: restante,
  restante,
  costoUnitario,
});

// Fragancia: nuestra, la fábrica no la pone. Alcohol: mixto. Frasco: nuestro.
const materias = [mp("fragancia"), mp("alcohol", 2500), mp("frasco", undefined, "un")];
const formulas: Formula[] = [
  {
    id: "f1",
    nombre: "Fragancia",
    componentes: [
      { id: "c1", materiaPrimaId: "fragancia", porcentaje: 10 },
      { id: "c2", materiaPrimaId: "alcohol", porcentaje: 90 },
    ],
  },
];
const pres: Presentacion[] = [
  {
    id: "p120",
    formulaId: "f1",
    productoId: "prod120",
    mlPorUnidad: 100,
    maquilaPorUnidad: 200,
    activa: true,
    componentes: [{ id: "e1", materiaPrimaId: "frasco", cantidadPorUnidad: 1 }],
  },
  { id: "p20l", formulaId: "f1", insumoId: "ins20", mlPorUnidad: 20000, maquilaPorUnidad: 3000, activa: true, componentes: [] },
];
const destinos = { productos: [{ id: "prod120", detalle: "Fragancia 100 ml" }], insumos: [{ id: "ins20", nombre: "Fragancia 20 L" }] };

describe("calcularRecepcion", () => {
  // 10 frascos de 100 ml = 1 L: 0,1 L fragancia + 0,9 L alcohol + 10 frascos.
  const lotes = [lote("fragA", "fragancia", 0.05, 20000), lote("fragB", "fragancia", 1, 30000), lote("alc", "alcohol", 0.5, 2000), lote("fra", "frasco", 50, 170)];

  it("consume FIFO lo nuestro y lo que falta lo pone la fábrica", () => {
    const r = calcularRecepcion([{ presentacionId: "p120", unidades: 10 }], pres, formulas, materias, lotes, destinos);
    if ("error" in r) throw new Error(r.error);
    expect(r.consumos).toEqual([
      { loteId: "fragA", materiaPrimaId: "fragancia", cantidad: 0.05, costoUnitario: 20000 },
      { loteId: "fragB", materiaPrimaId: "fragancia", cantidad: 0.05, costoUnitario: 30000 },
      { loteId: "alc", materiaPrimaId: "alcohol", cantidad: 0.5, costoUnitario: 2000 },
      { loteId: "fra", materiaPrimaId: "frasco", cantidad: 10, costoUnitario: 170 },
    ]);
    // 0,4 L de alcohol que faltan × $2.500
    expect(r.totalMateriasFabrica).toBe(1000);
    // fragancia 1.000 + 1.500, alcohol 1.000, frascos 1.700
    expect(r.totalPropias).toBe(5200);
    expect(r.totalMaquila).toBe(2000);
    expect(r.usos.find((u) => u.materiaPrimaId === "alcohol")).toEqual({ materiaPrimaId: "alcohol", propia: 0.5, fabrica: 0.4 });
    expect(r.faltantes).toEqual([]);
  });

  it("lo que pone la fábrica se paga a su precio, aunque la ficha tenga costo de compra", () => {
    const conFicha = materias.map((m) => (m.id === "alcohol" ? { ...m, precioCompra: 3000, fleteTotal: 1000, fleteCantidad: 10 } : m));
    const r = calcularRecepcion([{ presentacionId: "p120", unidades: 10 }], pres, formulas, conFicha, lotes, destinos);
    if ("error" in r) throw new Error(r.error);
    // 0,4 L de alcohol que faltan × $2.500 de la fábrica; el total cuadra con el detalle
    expect(r.totalMateriasFabrica).toBe(1000);
    expect(r.deFabrica.reduce((s, d) => s + d.monto, 0)).toBe(1000);
  });

  it("bloquea lo que la fábrica no pone, sumando todas las líneas", () => {
    const r = calcularRecepcion(
      [
        { presentacionId: "p20l", unidades: 1 },
        { presentacionId: "p120", unidades: 10 },
      ],
      pres,
      formulas,
      materias,
      lotes,
      destinos
    );
    if ("error" in r) throw new Error(r.error);
    // 20 L × 10% = 2 L + 0,1 L; hay 1,05 L
    expect(r.faltantes).toEqual([{ materiaPrimaId: "fragancia", nombre: "fragancia", unidad: "L", falta: 1.05 }]);
  });

  it("pide unidades enteras para productos y rechaza 0", () => {
    expect(calcularRecepcion([{ presentacionId: "p120", unidades: 1.5 }], pres, formulas, materias, lotes, destinos)).toHaveProperty("error");
    expect(calcularRecepcion([{ presentacionId: "p20l", unidades: 0 }], pres, formulas, materias, lotes, destinos)).toHaveProperty("error");
    expect(calcularRecepcion([{ presentacionId: "p20l", unidades: 0.5 }], pres, formulas, materias, [lote("f", "fragancia", 5, 1)], destinos)).not.toHaveProperty("error");
  });
});

describe("usoDeLoNuestro", () => {
  it("junta los lotes de una misma materia prima y cuadra con el total de lo nuestro", () => {
    const lotes = [lote("fragA", "fragancia", 0.05, 20000), lote("fragB", "fragancia", 1, 30000), lote("alc", "alcohol", 0.5, 2000), lote("fra", "frasco", 50, 170)];
    const r = calcularRecepcion([{ presentacionId: "p120", unidades: 10 }], pres, formulas, materias, lotes, destinos);
    if ("error" in r) throw new Error(r.error);
    const usos = usoDeLoNuestro(r.consumos);
    expect(usos).toEqual([
      { materiaPrimaId: "fragancia", cantidad: 0.1, monto: 2500 },
      { materiaPrimaId: "alcohol", cantidad: 0.5, monto: 1000 },
      { materiaPrimaId: "frasco", cantidad: 10, monto: 1700 },
    ]);
    expect(usos.reduce((s, u) => s + u.monto, 0)).toBe(r.totalPropias);
  });
});

describe("consumirFifo", () => {
  it("saca del más antiguo y avisa si no alcanza", () => {
    const lotes = [lote("a", "x", 1, 10), lote("b", "x", 2, 20)];
    expect(consumirFifo(lotes, 1.5)).toEqual([
      { loteId: "a", materiaPrimaId: "x", cantidad: 1, costoUnitario: 10 },
      { loteId: "b", materiaPrimaId: "x", cantidad: 0.5, costoUnitario: 20 },
    ]);
    expect(consumirFifo(lotes, 4)).toBeNull();
  });
});

describe("costoEstimadoPorUnidad", () => {
  it("usa el lote más antiguo o el precio de fábrica, y avisa si falta precio", () => {
    const c = costoEstimadoPorUnidad(pres[0], formulas[0], materias, [lote("fragA", "fragancia", 1, 20000)]);
    // fragancia 0,01 L × 20.000 + alcohol 0,09 L × 2.500 = 425; frasco sin lote ni precio
    expect(c).toMatchObject({ maquila: 200, mezcla: 425, envases: 0, materias: 425, total: 625, sinPrecio: true });
    // El detalle trae el costo de cada producto usado y marca el que no tiene costo.
    expect(c.detalle.map((d) => [d.materiaPrimaId, d.parte, Math.round(d.costo), d.sinPrecio])).toEqual([
      ["fragancia", "mezcla", 200, false],
      ["alcohol", "mezcla", 225, false],
      ["frasco", "envase", 0, true],
    ]);
  });

  it("sin lote ni precio de fábrica, valoriza al valor neto de compra de la ficha", () => {
    const conCompra = materias.map((m) => (m.id === "frasco" ? { ...m, precioCompra: 150 } : m));
    const c = costoEstimadoPorUnidad(pres[0], formulas[0], conCompra, [lote("fragA", "fragancia", 1, 20000)]);
    expect(c).toMatchObject({ envases: 150, total: 775, sinPrecio: false });
  });

  it("sin stock, el costo de la ficha manda aunque la ponga la fábrica", () => {
    // alcohol: la fábrica lo pone a 2.500, pero la ficha dice 3.000 → 0,09 L × 3.000 = 270
    const conFicha = materias.map((m) => (m.id === "alcohol" ? { ...m, precioCompra: 3000 } : m));
    const c = costoEstimadoPorUnidad(pres[0], formulas[0], conFicha, [lote("fragA", "fragancia", 1, 20000)]);
    expect(c.mezcla).toBe(470);
  });

  it("al valor de compra le suma el flete prorrateado de la ficha", () => {
    // frasco 150 + flete 5.000 / 100 un = 200 por frasco
    const conFlete = materias.map((m) => (m.id === "frasco" ? { ...m, precioCompra: 150, fleteTotal: 5000, fleteCantidad: 100 } : m));
    const c = costoEstimadoPorUnidad(pres[0], formulas[0], conFlete, [lote("fragA", "fragancia", 1, 20000)]);
    expect(c).toMatchObject({ envases: 200, sinPrecio: false });
  });

  it("los insumos de la fórmula van por unidad, no en %, y se suman a la presentación", () => {
    const conItems: Formula = { ...formulas[0], componentes: [...formulas[0].componentes, { id: "c3", materiaPrimaId: "frasco", porcentaje: 0, cantidadPorUnidad: 1 }] };
    const conCompra = materias.map((m) => (m.id === "frasco" ? { ...m, precioCompra: 150 } : m));
    // la presentación ya trae 1 frasco: con el de la fórmula son 2 (300); la mezcla no cambia
    const c = costoEstimadoPorUnidad(pres[0], conItems, conCompra, [lote("fragA", "fragancia", 1, 20000)]);
    expect(c).toMatchObject({ mezcla: 425, envases: 300 });
    expect(validarFormula(conItems)).toEqual([]);
    const litro = costoMezclaPorLitro(conItems, conCompra, [lote("fragA", "fragancia", 1, 20000)]);
    expect(litro).toMatchObject({ total: 4250, totalItems: 150, sinPrecio: false });
  });

  it("costea 1 litro de la mezcla por producto", () => {
    const c = costoMezclaPorLitro(formulas[0], materias, [lote("fragA", "fragancia", 1, 20000)]);
    // fragancia 0,1 L × 20.000 + alcohol 0,9 L × 2.500
    expect(c.total).toBe(4250);
    expect(c.detalle.map((d) => Math.round(d.costo))).toEqual([2000, 2250]);
  });
});

describe("totalesConIva", () => {
  it("suma 19% sobre el neto de maquila + fábrica", () => {
    expect(totalesConIva(7500, 1250)).toEqual({ neto: 8750, iva: 1663, total: 10413 });
  });
});

describe("validaciones", () => {
  it("fórmula: no pasa de 100% ni repite materias", () => {
    const f: Formula = {
      id: "f",
      nombre: "x",
      componentes: [
        { id: "a", materiaPrimaId: "m", porcentaje: 60 },
        { id: "b", materiaPrimaId: "m", porcentaje: 50 },
      ],
    };
    expect(validarFormula(f).length).toBe(2);
    expect(validarFormula(formulas[0])).toEqual([]);
  });

  it("presentación: un solo destino y formato", () => {
    expect(validarPresentacion({ ...pres[0], insumoId: "ins20" })).toContain("Elige el producto o el insumo al que suma stock");
    expect(validarPresentacion({ ...pres[0], mlPorUnidad: 0 })).toContain("Indica el formato (ml por unidad)");
    expect(validarPresentacion(pres[0])).toEqual([]);
  });
});

describe("filasProductosTerminados", () => {
  const lotes = [lote("fragA", "fragancia", 1, 20000), lote("fra", "frasco", 50, 170)];
  const base = {
    presentaciones: pres,
    formulas: [{ ...formulas[0], categoria: "Tienda ZUPER" }],
    materias,
    lotes,
    productos: [{ id: "prod120", detalle: "Fragancia 100 ml", valorVenta: 3990, stock: 7 }],
    insumos: [{ id: "ins20", nombre: "Fragancia 20 L", stock: 2 }],
  };

  it("desglosa costo y calcula margen sobre el neto del precio con IVA", () => {
    const [f] = filasProductosTerminados({ ...base, recepciones: [] });
    // mezcla: 0,01 L × 20.000 + 0,09 L × 2.500 = 425; frasco 170; maquila 200
    expect(f).toMatchObject({ nombre: "Fragancia 100 ml", categoria: "Tienda ZUPER", mezcla: 425, envases: 170, maquila: 200, costo: 795, stock: 7 });
    expect(f).toMatchObject({ precioVenta: 4748, precioNeto: 3990, margen: 3195, margenPct: 80.1 });
  });

  it("toma el costo real de la recepción más nueva y deja los insumos sin precio de venta", () => {
    const recepciones = [
      { id: "r2", fecha: "2026-10-05", totalMaquila: 0, totalMateriasFabrica: 0, totalPropias: 0, propia: false, deFabrica: [], lineas: [{ presentacionId: "p120", nombre: "x", unidades: 10, maquila: 2000, materiasFabrica: 1000, propias: 5000 }] },
      { id: "r1", fecha: "2026-10-01", totalMaquila: 0, totalMateriasFabrica: 0, totalPropias: 0, propia: false, deFabrica: [], lineas: [{ presentacionId: "p120", nombre: "x", unidades: 1, maquila: 1, materiasFabrica: 1, propias: 1 }] },
    ];
    const filas = filasProductosTerminados({ ...base, recepciones });
    expect(filas.find((f) => f.presentacionId === "p120")).toMatchObject({ ultimoCostoReal: 800, ultimaRecepcion: "2026-10-05" });
    const insumo = filas.find((f) => f.presentacionId === "p20l")!;
    expect(insumo.destino).toBe("insumo");
    expect(insumo.precioVenta).toBeUndefined();
  });

  it("marca el stock compartido cuando dos presentaciones suman al mismo producto", () => {
    const otra = { ...pres.find((p) => p.id === "p120")!, id: "p120b" };
    const filas = filasProductosTerminados({ ...base, presentaciones: [...pres, otra], recepciones: [] });
    expect(filas.filter((f) => f.nombre === "Fragancia 100 ml").map((f) => f.stockCompartidoCon)).toEqual([1, 1]);
    expect(filas.find((f) => f.presentacionId === "p20l")!.stockCompartidoCon).toBe(0);
  });
});

describe("costo estimado y planilla: casos del review", () => {
  it("el estimado reparte entre lotes y precio de fábrica como una recepción", () => {
    // 1 unidad de 100 ml necesita 0,01 L de fragancia; el lote tiene 0,004 L.
    const materias2 = [mp("fragancia", 2000), mp("alcohol", 2500), mp("frasco", 100, "un")];
    const c = costoEstimadoPorUnidad(pres[0], formulas[0], materias2, [lote("fragA", "fragancia", 0.004, 20000)]);
    // fragancia 0,004 × 20.000 + 0,006 × 2.000 = 92; alcohol 0,09 × 2.500 = 225; frasco 100
    expect(c).toMatchObject({ mezcla: 317, envases: 100, total: 617, sinPrecio: false });
  });

  it("sin costo completo no hay margen", () => {
    const [f] = filasProductosTerminados({
      presentaciones: [pres[0]],
      formulas,
      materias,
      lotes: [],
      recepciones: [],
      productos: [{ id: "prod120", detalle: "Fragancia 100 ml", valorVenta: 3990, stock: 1 }],
      insumos: [],
    });
    expect(f.sinPrecio).toBe(true);
    expect(f.precioNeto).toBe(3990);
    expect(f.margen).toBeUndefined();
    expect(f.margenPct).toBeUndefined();
  });

  it("el último costo real suma todas las líneas de la misma recepción", () => {
    const recepciones = [
      {
        id: "r",
        fecha: "2026-10-08",
        totalMaquila: 0,
        totalMateriasFabrica: 0,
        totalPropias: 0,
        propia: false,
        deFabrica: [],
        lineas: [
          { presentacionId: "p120", nombre: "x", unidades: 1, maquila: 1000, materiasFabrica: 0, propias: 0 },
          { presentacionId: "p120", nombre: "x", unidades: 99, maquila: 50000, materiasFabrica: 0, propias: 0 },
        ],
      },
    ];
    const [f] = filasProductosTerminados({
      presentaciones: [pres[0]],
      formulas,
      materias,
      lotes: [],
      recepciones,
      productos: [{ id: "prod120", detalle: "x", valorVenta: 0, stock: 0 }],
      insumos: [],
    });
    expect(f.ultimoCostoReal).toBe(510);
  });

  it("ordena categorías con Sin categoría al final", () => {
    expect(["Sin categoría", "Tienda", "Insumos"].sort(compararCategoria)).toEqual(["Insumos", "Tienda", "Sin categoría"]);
  });
});

describe("mano de obra", () => {
  const manoObra: MateriaPrima = { ...mp("envasado", undefined, "hr"), tipo: "mano_obra", costoManoObra: 6000 };
  const presMO: Presentacion = { ...pres[0], componentes: [{ id: "mo", materiaPrimaId: "envasado", cantidadPorUnidad: 0.05 }] };

  it("es inagotable: suma su costo a lo nuestro sin lotes ni faltante", () => {
    const r = calcularRecepcion([{ presentacionId: "p120", unidades: 10 }], [presMO], formulas, [...materias, manoObra], [lote("f", "fragancia", 1, 20000)], destinos);
    if ("error" in r) throw new Error(r.error);
    expect(r.faltantes).toEqual([]);
    // 10 × 0,05 h = 0,5 h × 6.000 = 3.000 (+ fragancia 0,1 L × 20.000 = 2.000)
    expect(r.totalPropias).toBe(5000);
    expect(r.consumos.some((c) => c.materiaPrimaId === "envasado")).toBe(false);
    expect(r.usos.find((u) => u.materiaPrimaId === "envasado")).toEqual({ materiaPrimaId: "envasado", propia: 0.5, fabrica: 0 });
  });

  it("entra al costo estimado por unidad", () => {
    const c = costoEstimadoPorUnidad(presMO, formulas[0], [...materias, manoObra], [lote("f", "fragancia", 1, 20000)]);
    // fragancia 200 + alcohol 225 (fábrica) + mano de obra 300
    expect(c).toMatchObject({ mezcla: 425, envases: 300, sinPrecio: false });
  });
});

describe("química: lo que pone y la cuenta", () => {
  it("frascos y envases son nuestros: aunque tengan precio de fábrica, si no alcanza es faltante", () => {
    const frascoConPrecio: MateriaPrima = { ...mp("frasco", 150, "un"), tipo: "insumo" };
    const ms = [mp("fragancia"), mp("alcohol", 2500), frascoConPrecio];
    const lotes = [lote("frag", "fragancia", 1, 30000), lote("alc", "alcohol", 10, 2000), lote("fra", "frasco", 4, 170)];
    const r = calcularRecepcion([{ presentacionId: "p120", unidades: 10 }], pres, formulas, ms, lotes, destinos);
    if ("error" in r) throw new Error(r.error);
    expect(r.faltantes).toEqual([{ materiaPrimaId: "frasco", nombre: "frasco", unidad: "un", falta: 6 }]);
    expect(r.deFabrica).toEqual([]);
  });

  it("guarda por materia prima cuánto puso la fábrica y a qué precio", () => {
    // 10 × 100 ml: 0,9 L de alcohol; tenemos 0,5 → la fábrica pone 0,4 a $2.500.
    const lotes = [lote("frag", "fragancia", 1, 30000), lote("alc", "alcohol", 0.5, 2000), lote("fra", "frasco", 50, 170)];
    const r = calcularRecepcion([{ presentacionId: "p120", unidades: 10 }], pres, formulas, materias, lotes, destinos);
    if ("error" in r) throw new Error(r.error);
    expect(r.deFabrica).toEqual([{ materiaPrimaId: "alcohol", nombre: "alcohol", unidad: "L", cantidad: 0.4, precioUnitario: 2500, monto: 1000 }]);
    expect(r.totalMateriasFabrica).toBe(1000);
  });

  it("resumenCuentaQuimica suma por materia prima y por producto, ignora lo propio y separa lo sin detalle", () => {
    const base = { totalPropias: 0, propia: false, lineas: [] as RecepcionFabrica["lineas"], deFabrica: [] as RecepcionFabrica["deFabrica"] };
    const recs: RecepcionFabrica[] = [
      {
        ...base,
        id: "r1",
        fecha: "2026-12-01",
        totalMaquila: 2000,
        totalMateriasFabrica: 1000,
        lineas: [{ presentacionId: "p120", nombre: "Fragancia 100 ml", unidades: 10, maquila: 2000, materiasFabrica: 1000, propias: 0 }],
        deFabrica: [{ materiaPrimaId: "alcohol", nombre: "alcohol", unidad: "L", cantidad: 0.4, precioUnitario: 2500, monto: 1000 }],
      },
      {
        ...base,
        id: "r2",
        fecha: "2026-12-05",
        totalMaquila: 1000,
        totalMateriasFabrica: 1500,
        lineas: [{ presentacionId: "p120", nombre: "Fragancia 100 ml", unidades: 5, maquila: 1000, materiasFabrica: 1500, propias: 0 }],
        deFabrica: [{ materiaPrimaId: "alcohol", nombre: "alcohol", unidad: "L", cantidad: 0.5, precioUnitario: 3000, monto: 1500 }],
      },
      { ...base, id: "viejo", fecha: "2026-10-01", totalMaquila: 0, totalMateriasFabrica: 700 },
      // Fabricación antigua, sin nada de la química: no entra.
      { ...base, id: "nuestra", fecha: "2026-12-06", propia: true, totalMaquila: 0, totalMateriasFabrica: 0, totalPropias: 9999 },
    ];
    expect(resumenCuentaQuimica([...recs, { ...base, id: "fab", fecha: "2026-12-07", propia: true, totalMaquila: 500, totalMateriasFabrica: 0 }]).totalMaquila).toBe(3500);
    const r = resumenCuentaQuimica(recs);
    expect(r.recepciones).toBe(3);
    expect(r.materias).toEqual([
      { clave: "alcohol", materiaPrimaId: "alcohol", nombre: "alcohol", unidad: "L", cantidad: 0.9, monto: 2500, precioPromedio: 2778 },
    ]);
    expect(r.productos).toEqual([{ nombre: "Fragancia 100 ml", unidades: 15, maquila: 3000 }]);
    expect(r.sinDetalle).toBe(700);
    expect(r.recepcionesSinDetalle).toBe(1);
    expect(r.redondeo).toBe(0);
    expect(r.totalInsumos).toBe(3200);
    expect(r.totalMaquila).toBe(3000);
    expect(r).toMatchObject({ neto: 6200, iva: 1178, total: 7378 });
  });
});
