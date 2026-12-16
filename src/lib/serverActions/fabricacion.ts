"use server";

import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  formulaComponentes,
  formulas,
  insumos,
  lotesMateriaPrima,
  materiasPrimas,
  movimientosContables,
  movimientosMateriaPrima,
  presentacionComponentes,
  presentaciones,
  productos,
  proveedores,
  recepcionesFabrica,
  recepcionFabricaLineas,
  recepcionFabricaMaterias,
} from "@/db/schema";
import * as dataAccess from "@/lib/dataAccess";
import { fmtCLP, uid, uidMovimientoContable } from "@/lib/helpers";
import {
  calcularRecepcion,
  consumirFifo,
  redondearCantidad,
  totalesConIva,
  validarFormula,
  validarPresentacion,
  type LineaRecepcionInput,
} from "@/lib/logic";
import { sesionActual, tieneModulo } from "@/lib/session";
import type {
  DatosFabricacion,
  Formula,
  Insumo,
  LoteMateriaPrima,
  MateriaPrima,
  MovimientoContable,
  Presentacion,
  Producto,
  RecepcionFabrica,
  TipoMateriaPrima,
  TipoMovimientoMateriaPrima,
} from "@/types";

type Resultado<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const SIN_ACCESO = { ok: false as const, error: "Tu perfil no tiene acceso a Fabricación" };

/** Categoría del egreso si el proveedor no trae una propia (ver proveedores.categoria_gasto). */
const CATEGORIA_GASTO_FABRICA = "Insumos de Lavado";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

function loteFromRow(l: typeof lotesMateriaPrima.$inferSelect): LoteMateriaPrima {
  return {
    id: l.id,
    materiaPrimaId: l.materiaPrimaId,
    fecha: l.fecha,
    cantidad: l.cantidad,
    restante: l.restante,
    costoUnitario: l.costoUnitario,
    notas: l.notas || undefined,
  };
}

function materiaPrimaFromRow(m: typeof materiasPrimas.$inferSelect): MateriaPrima {
  return {
    id: m.id,
    nombre: m.nombre,
    tipo: (m.tipo as TipoMateriaPrima) || "materia_prima",
    costoManoObra: m.costoManoObra ?? undefined,
    unidad: m.unidad,
    formatoCompra: m.formatoCompra ?? undefined,
    precioFabrica: m.precioFabrica ?? undefined,
    precioCompra: m.precioCompra ?? undefined,
    fleteTotal: m.fleteTotal ?? undefined,
    fleteCantidad: m.fleteCantidad ?? undefined,
    stock: m.stock,
    stockMin: m.stockMin,
    activa: m.activa,
  };
}

function presentacionesFromRows(
  pres: (typeof presentaciones.$inferSelect)[],
  comps: (typeof presentacionComponentes.$inferSelect)[]
): Presentacion[] {
  return pres.map((p) => ({
    id: p.id,
    formulaId: p.formulaId,
    productoId: p.productoId || undefined,
    insumoId: p.insumoId || undefined,
    mlPorUnidad: p.mlPorUnidad,
    maquilaPorUnidad: p.maquilaPorUnidad,
    activa: p.activa,
    componentes: comps
      .filter((c) => c.presentacionId === p.id)
      .map((c) => ({ id: c.id, materiaPrimaId: c.materiaPrimaId, cantidadPorUnidad: c.cantidadPorUnidad })),
  }));
}

function formulasFromRows(fs: (typeof formulas.$inferSelect)[], comps: (typeof formulaComponentes.$inferSelect)[]): Formula[] {
  return fs.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    categoria: f.categoria || undefined,
    notas: f.notas || undefined,
    componentes: comps
      .filter((c) => c.formulaId === f.id)
      .map((c) => ({ id: c.id, materiaPrimaId: c.materiaPrimaId, porcentaje: c.porcentaje, cantidadPorUnidad: c.cantidadPorUnidad ?? undefined })),
  }));
}

/** Fuera de AppData a propósito: solo esta pantalla lo usa. */
export async function cargarFabricacion(): Promise<DatosFabricacion | { error: string }> {
  if (!(await tieneModulo("fabricacion"))) return { error: SIN_ACCESO.error };
  const db = getDb();
  try {
    const [mps, lotes, fs, fcomps, pres, pcomps, recs, movs] = await Promise.all([
      db.select().from(materiasPrimas).orderBy(asc(materiasPrimas.nombre)),
      db.select().from(lotesMateriaPrima).where(gt(lotesMateriaPrima.restante, 0)).orderBy(asc(lotesMateriaPrima.fecha), asc(lotesMateriaPrima.id)),
      db.select().from(formulas).orderBy(asc(formulas.nombre)),
      db.select().from(formulaComponentes),
      db.select().from(presentaciones),
      db.select().from(presentacionComponentes),
      db.select().from(recepcionesFabrica).orderBy(desc(recepcionesFabrica.fecha)).limit(200),
      db.select().from(movimientosMateriaPrima).orderBy(desc(movimientosMateriaPrima.fecha)).limit(1000),
    ]);
    const recIds = recs.map((r) => r.id);
    const [lineas, deFabrica] = recIds.length
      ? await Promise.all([
          db.select().from(recepcionFabricaLineas).where(inArray(recepcionFabricaLineas.recepcionId, recIds)),
          db.select().from(recepcionFabricaMaterias).where(inArray(recepcionFabricaMaterias.recepcionId, recIds)),
        ])
      : [[], []];
    return {
      materiasPrimas: mps.map(materiaPrimaFromRow),
      lotes: lotes.map(loteFromRow),
      formulas: formulasFromRows(fs, fcomps),
      presentaciones: presentacionesFromRows(pres, pcomps),
      recepciones: recs.map((r) => ({
        id: r.id,
        fecha: r.fecha,
        proveedorId: r.proveedorId || undefined,
        numeroDocumento: r.numeroDocumento || undefined,
        totalMaquila: r.totalMaquila,
        totalMateriasFabrica: r.totalMateriasFabrica,
        totalPropias: r.totalPropias,
        propia: r.propia,
        movimientoContableId: r.movimientoContableId || undefined,
        notas: r.notas || undefined,
        creadoPor: r.creadoPor || undefined,
        lineas: lineas
          .filter((l) => l.recepcionId === r.id)
          .map((l) => ({
            presentacionId: l.presentacionId || undefined,
            productoId: l.productoId || undefined,
            insumoId: l.insumoId || undefined,
            nombre: l.nombre,
            unidades: l.unidades,
            maquila: l.maquila,
            materiasFabrica: l.materiasFabrica,
            propias: l.propias,
          })),
        deFabrica: deFabrica
          .filter((d) => d.recepcionId === r.id)
          .map((d) => ({
            materiaPrimaId: d.materiaPrimaId || undefined,
            nombre: d.nombre,
            unidad: d.unidad,
            cantidad: d.cantidad,
            precioUnitario: d.precioUnitario,
            monto: d.monto,
          })),
      })),
      movimientos: movs.map((m) => ({
        id: m.id,
        materiaPrimaId: m.materiaPrimaId,
        loteId: m.loteId || undefined,
        fecha: m.fecha,
        tipo: m.tipo as TipoMovimientoMateriaPrima,
        cantidad: m.cantidad,
        costoUnitario: m.costoUnitario,
        recepcionId: m.recepcionId || undefined,
        notas: m.notas || undefined,
        creadoPor: m.creadoPor || undefined,
      })),
    };
  } catch (error) {
    // Error explícito y no listas vacías: una pantalla "sin materias primas"
    // invita a crearlas de nuevo y duplicarlas.
    console.error("Error cargando fabricación", error);
    return { error: "No se pudieron cargar los datos de Fabricación. Revisa la conexión y vuelve a intentar." };
  }
}

class OperacionInvalida extends Error {}

/** Crea o edita la ficha. El stock no se escribe directo: si viene `stock`
 * (el usuario cambió el campo), la diferencia contra `anterior` entra como un
 * ajuste (lote nuevo a `costoUnitario`, o salida FIFO si baja), igual que el
 * botón de ajuste, para que lotes, historial y costo sigan cuadrando.
 * `anterior` es el stock que vio la pantalla: si otra compra o recepción lo
 * movió mientras se editaba, no se adivina, se rechaza (si no, guardar la
 * ficha deshacía ese movimiento).
 * `revalorizar` (costo neto por unidad) deja todo el stock que queda (lotes
 * con saldo) a ese costo: es cómo la ficha aplica su valor + flete al stock
 * que ya existía. No toca recepciones ni movimientos ya registrados. */
export async function guardarMateriaPrima(
  mp: MateriaPrima,
  stock?: { anterior: number; existente: number; costoUnitario?: number },
  revalorizar?: number
): Promise<Resultado> {
  const sesion = await sesionActual();
  if (!sesion?.modulos.includes("fabricacion")) return SIN_ACCESO;
  const nombre = mp.nombre.trim();
  if (!nombre) return { ok: false, error: "Falta el nombre" };
  if (mp.precioFabrica !== undefined && mp.precioFabrica < 0) return { ok: false, error: "El precio de la fábrica no puede ser negativo" };
  if (mp.precioCompra !== undefined && mp.precioCompra < 0) return { ok: false, error: "El valor neto de compra no puede ser negativo" };
  if (mp.fleteTotal !== undefined && mp.fleteTotal < 0) return { ok: false, error: "El flete no puede ser negativo" };
  if (mp.fleteTotal !== undefined && !(mp.fleteCantidad !== undefined && mp.fleteCantidad > 0)) {
    return { ok: false, error: "Indica la cantidad transportada para prorratear el flete" };
  }
  if (mp.formatoCompra !== undefined && !(mp.formatoCompra > 0)) return { ok: false, error: "El formato de compra tiene que ser mayor a 0" };
  if (stock && !(stock.existente >= 0)) return { ok: false, error: "El stock existente no puede ser negativo" };
  if (stock && stock.existente > stock.anterior && !(stock.costoUnitario !== undefined && stock.costoUnitario >= 0)) {
    return { ok: false, error: "Indica el costo neto del stock que agregas" };
  }
  if (!["materia_prima", "insumo", "mano_obra"].includes(mp.tipo)) return { ok: false, error: "Tipo inválido" };
  const manoObra = mp.tipo === "mano_obra";
  if (manoObra && !(mp.costoManoObra !== undefined && mp.costoManoObra >= 0)) return { ok: false, error: "Indica el costo neto de la mano de obra" };
  if (manoObra && stock) return { ok: false, error: "La mano de obra no tiene stock" };
  if (revalorizar !== undefined && (manoObra || !(revalorizar >= 0))) return { ok: false, error: "Costo para revalorizar el stock inválido" };
  const id = mp.id || uid();
  // La mano de obra no lleva formato, precio de fábrica ni mínimo: no tiene stock.
  const campos = {
    nombre,
    tipo: mp.tipo,
    costoManoObra: manoObra ? mp.costoManoObra! : null,
    unidad: mp.unidad.trim() || "L",
    formatoCompra: manoObra ? null : (mp.formatoCompra ?? null),
    precioFabrica: manoObra ? null : (mp.precioFabrica ?? null),
    precioCompra: manoObra ? null : (mp.precioCompra ?? null),
    fleteTotal: manoObra ? null : (mp.fleteTotal ?? null),
    fleteCantidad: manoObra || mp.fleteTotal === undefined ? null : (mp.fleteCantidad ?? null),
    stockMin: Math.max(0, mp.stockMin || 0),
    activa: mp.activa,
  };
  try {
    await getDb().transaction(async (tx) => {
      const [actual] = await tx
        .select({ stock: materiasPrimas.stock, unidad: materiasPrimas.unidad })
        .from(materiasPrimas)
        .where(eq(materiasPrimas.id, id))
        .for("update");
      // Con stock, la unidad no cambia: los lotes y su costo quedarían leídos en otra unidad.
      if (actual && actual.stock !== 0 && actual.unidad !== campos.unidad) {
        throw new OperacionInvalida("No se puede cambiar la unidad mientras tenga stock: primero déjalo en 0 con un ajuste");
      }
      if (actual && actual.stock !== 0 && manoObra) {
        throw new OperacionInvalida("Tiene stock: para pasarla a mano de obra, primero déjalo en 0 con un ajuste");
      }
      if (stock && actual && redondearCantidad(actual.stock) !== redondearCantidad(stock.anterior)) {
        throw new OperacionInvalida("El stock cambió mientras editabas (otra compra o recepción). Cierra, revisa el stock nuevo y vuelve a intentar");
      }
      await tx.insert(materiasPrimas).values({ id, ...campos }).onConflictDoUpdate({ target: materiasPrimas.id, set: campos });
      if (stock) {
        const delta = redondearCantidad(stock.existente - (actual?.stock ?? 0));
        if (delta) await moverStockTx(tx, id, "ajuste", delta, delta > 0 ? stock.costoUnitario : undefined, "Stock existente (ficha)", sesion.nombre);
      }
      if (revalorizar !== undefined) {
        await tx
          .update(lotesMateriaPrima)
          .set({ costoUnitario: revalorizar })
          .where(and(eq(lotesMateriaPrima.materiaPrimaId, id), gt(lotesMateriaPrima.restante, 0)));
      }
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof OperacionInvalida) return { ok: false, error: error.message };
    console.error("Error guardando materia prima", error);
    return { ok: false, error: "No se pudo guardar la materia prima" };
  }
}

export async function eliminarMateriaPrima(id: string): Promise<Resultado> {
  if (!(await tieneModulo("fabricacion"))) return SIN_ACCESO;
  const db = getDb();
  const [enFormula, enPresentacion] = await Promise.all([
    db.select({ id: formulaComponentes.id }).from(formulaComponentes).where(eq(formulaComponentes.materiaPrimaId, id)).limit(1),
    db.select({ id: presentacionComponentes.id }).from(presentacionComponentes).where(eq(presentacionComponentes.materiaPrimaId, id)).limit(1),
  ]);
  if (enFormula.length || enPresentacion.length) {
    return { ok: false, error: "Esta materia prima se usa en una fórmula o presentación: sácala de ahí o desactívala" };
  }
  try {
    await db.delete(materiasPrimas).where(eq(materiasPrimas.id, id));
    return { ok: true };
  } catch (error) {
    console.error("Error eliminando materia prima", error);
    return { ok: false, error: "No se pudo eliminar la materia prima" };
  }
}

/** Mueve el stock de lo nuestro dentro de una transacción ya abierta.
 * - cantidad positiva: lote nuevo a `costoUnitario` (neto); si no viene, al
 *   costo del último lote (o 0).
 * - cantidad negativa: sale FIFO de los lotes; no puede dejar stock negativo. */
async function moverStockTx(
  tx: Tx,
  materiaPrimaId: string,
  tipo: "compra" | "ajuste",
  cantidad: number,
  costoUnitario: number | undefined,
  notas: string | null,
  creadoPor: string
): Promise<void> {
  const fecha = new Date().toISOString();
  const [mp] = await tx.select().from(materiasPrimas).where(eq(materiasPrimas.id, materiaPrimaId)).for("update");
  if (!mp) throw new OperacionInvalida("La materia prima ya no existe");
  if (mp.tipo === "mano_obra") throw new OperacionInvalida("La mano de obra no tiene stock");
  if (cantidad > 0) {
    let costo = costoUnitario;
    if (costo === undefined) {
      const [ultimo] = await tx
        .select({ costo: lotesMateriaPrima.costoUnitario })
        .from(lotesMateriaPrima)
        .where(eq(lotesMateriaPrima.materiaPrimaId, mp.id))
        .orderBy(desc(lotesMateriaPrima.fecha))
        .limit(1);
      costo = ultimo?.costo ?? 0;
    }
    const loteId = uid();
    await tx.insert(lotesMateriaPrima).values({ id: loteId, materiaPrimaId: mp.id, fecha, cantidad, restante: cantidad, costoUnitario: costo, notas, creadoPor });
    await tx.insert(movimientosMateriaPrima).values({ id: `${loteId}-m`, materiaPrimaId: mp.id, loteId, fecha, tipo, cantidad, costoUnitario: costo, notas, creadoPor });
  } else {
    const lotes = (
      await tx
        .select()
        .from(lotesMateriaPrima)
        .where(eq(lotesMateriaPrima.materiaPrimaId, mp.id))
        .orderBy(asc(lotesMateriaPrima.fecha), asc(lotesMateriaPrima.id))
        .for("update")
    ).map(loteFromRow);
    const salidas = consumirFifo(lotes, -cantidad);
    if (!salidas) throw new OperacionInvalida(`No hay tanto stock: quedan ${mp.stock} ${mp.unidad}`);
    const movId = uid();
    for (const sal of salidas) {
      await tx.update(lotesMateriaPrima).set({ restante: sql`${lotesMateriaPrima.restante} - ${sal.cantidad}` }).where(eq(lotesMateriaPrima.id, sal.loteId));
      await tx.insert(movimientosMateriaPrima).values({
        id: `${movId}-${sal.loteId}`,
        materiaPrimaId: mp.id,
        loteId: sal.loteId,
        fecha,
        tipo: "ajuste",
        cantidad: -sal.cantidad,
        costoUnitario: sal.costoUnitario,
        notas,
        creadoPor,
      });
    }
  }
  await tx.update(materiasPrimas).set({ stock: sql`${materiasPrimas.stock} + ${cantidad}` }).where(eq(materiasPrimas.id, mp.id));
}

/** Compra o ajuste de lo nuestro (ver moverStockTx). La factura de una
 * compra se registra en Contabilidad como siempre: acá no se crea egreso,
 * para no duplicar el gasto. Un ajuste positivo entra al costo del último lote. */
export async function moverStockMateriaPrima(input: {
  materiaPrimaId: string;
  tipo: "compra" | "ajuste";
  cantidad: number;
  costoUnitario?: number;
  notas?: string;
}): Promise<Resultado> {
  const sesion = await sesionActual();
  if (!sesion?.modulos.includes("fabricacion")) return SIN_ACCESO;
  const cantidad = redondearCantidad(input.cantidad);
  if (!cantidad) return { ok: false, error: "Indica una cantidad distinta de 0" };
  if (input.tipo === "compra" && cantidad < 0) return { ok: false, error: "Una compra no puede ser negativa: usa un ajuste" };
  if (input.tipo === "compra" && !(input.costoUnitario !== undefined && input.costoUnitario >= 0)) {
    return { ok: false, error: "Indica el costo neto de la compra" };
  }
  try {
    await getDb().transaction((tx) =>
      moverStockTx(tx, input.materiaPrimaId, input.tipo, cantidad, input.tipo === "compra" ? input.costoUnitario : undefined, input.notas?.trim() || null, sesion.nombre)
    );
    return { ok: true };
  } catch (error) {
    if (error instanceof OperacionInvalida) return { ok: false, error: error.message };
    console.error("Error moviendo stock de materia prima", error);
    return { ok: false, error: "No se pudo guardar el movimiento" };
  }
}

/** "tienda zuper" o "Tienda  ZUPER " se guardan como la "Tienda ZUPER" que ya
 * existe: la categoría es texto libre y sin esto cada variante abre un grupo. */
async function categoriaCanonica(tx: Tx, categoria: string | undefined): Promise<string | null> {
  const limpia = categoria?.trim().replace(/\s+/g, " ");
  if (!limpia) return null;
  const existentes = await tx.selectDistinct({ categoria: formulas.categoria }).from(formulas);
  const clave = limpia.toLocaleLowerCase("es");
  return existentes.find((e) => e.categoria?.trim().toLocaleLowerCase("es") === clave)?.categoria ?? limpia;
}

export async function guardarFormula(formula: Formula): Promise<Resultado> {
  if (!(await tieneModulo("fabricacion"))) return SIN_ACCESO;
  const errores = validarFormula(formula);
  if (errores.length) return { ok: false, error: errores[0] };
  const id = formula.id || uid();
  try {
    await getDb().transaction(async (tx) => {
      const campos = { nombre: formula.nombre.trim(), categoria: await categoriaCanonica(tx, formula.categoria), notas: formula.notas?.trim() || null };
      await tx.insert(formulas).values({ id, ...campos }).onConflictDoUpdate({ target: formulas.id, set: campos });
      await tx.delete(formulaComponentes).where(eq(formulaComponentes.formulaId, id));
      if (formula.componentes.length) {
        await tx
          .insert(formulaComponentes)
          .values(
            formula.componentes.map((c, i) => ({
              id: `${id}-${i}-${uid()}`,
              formulaId: id,
              materiaPrimaId: c.materiaPrimaId,
              porcentaje: c.cantidadPorUnidad !== undefined ? 0 : c.porcentaje,
              cantidadPorUnidad: c.cantidadPorUnidad ?? null,
            }))
          );
      }
    });
    return { ok: true };
  } catch (error) {
    console.error("Error guardando fórmula", error);
    return { ok: false, error: "No se pudo guardar la fórmula" };
  }
}

export async function eliminarFormula(id: string): Promise<Resultado> {
  if (!(await tieneModulo("fabricacion"))) return SIN_ACCESO;
  try {
    await getDb().delete(formulas).where(eq(formulas.id, id));
    return { ok: true };
  } catch (error) {
    console.error("Error eliminando fórmula", error);
    return { ok: false, error: "No se pudo eliminar la fórmula" };
  }
}

export async function guardarPresentacion(p: Presentacion): Promise<Resultado> {
  if (!(await tieneModulo("fabricacion"))) return SIN_ACCESO;
  const errores = validarPresentacion(p);
  if (errores.length) return { ok: false, error: errores[0] };
  const id = p.id || uid();
  try {
    await getDb().transaction(async (tx) => {
      const campos = {
        formulaId: p.formulaId,
        productoId: p.productoId || null,
        insumoId: p.insumoId || null,
        mlPorUnidad: p.mlPorUnidad,
        maquilaPorUnidad: p.maquilaPorUnidad,
        activa: p.activa,
      };
      await tx.insert(presentaciones).values({ id, ...campos }).onConflictDoUpdate({ target: presentaciones.id, set: campos });
      await tx.delete(presentacionComponentes).where(eq(presentacionComponentes.presentacionId, id));
      if (p.componentes.length) {
        await tx.insert(presentacionComponentes).values(
          p.componentes.map((c, i) => ({ id: `${id}-${i}-${uid()}`, presentacionId: id, materiaPrimaId: c.materiaPrimaId, cantidadPorUnidad: c.cantidadPorUnidad }))
        );
      }
    });
    return { ok: true };
  } catch (error) {
    console.error("Error guardando presentación", error);
    // producto_id / insumo_id son unique: el caso típico es repetir el destino.
    return { ok: false, error: "No se pudo guardar la presentación (¿ese producto o insumo ya tiene una?)" };
  }
}

export async function eliminarPresentacion(id: string): Promise<Resultado> {
  if (!(await tieneModulo("fabricacion"))) return SIN_ACCESO;
  try {
    await getDb().delete(presentaciones).where(eq(presentaciones.id, id));
    return { ok: true };
  } catch (error) {
    console.error("Error eliminando presentación", error);
    return { ok: false, error: "No se pudo eliminar la presentación" };
  }
}

export interface RecepcionFabricaInput {
  /** Registrada desde la pestaña Fabricación (solo cambia dónde se lista):
   * igual que una recepción, la química completa lo que falta y cobra maquila. */
  propia?: boolean;
  proveedorId?: string;
  numeroDocumento?: string;
  notas?: string;
  lineas: LineaRecepcionInput[];
}

async function leerParaRecepcion(tx: Tx, presentacionIds: string[]) {
  // En serie a propósito: una transacción es UNA conexión, y queries
  // simultáneas sobre la misma conexión se cuelgan (ver src/db/index.ts).
  const presRows = await tx.select().from(presentaciones).where(inArray(presentaciones.id, presentacionIds));
  const pcomps = await tx.select().from(presentacionComponentes).where(inArray(presentacionComponentes.presentacionId, presentacionIds));
  const formulaIds = [...new Set(presRows.map((p) => p.formulaId))];
  const fs = formulaIds.length ? await tx.select().from(formulas).where(inArray(formulas.id, formulaIds)) : [];
  const fcomps = formulaIds.length ? await tx.select().from(formulaComponentes).where(inArray(formulaComponentes.formulaId, formulaIds)) : [];
  // FOR UPDATE: dos recepciones simultáneas no pueden consumir el mismo saldo.
  const mps = await tx.select().from(materiasPrimas).orderBy(asc(materiasPrimas.id)).for("update");
  const lotes = await tx
    .select()
    .from(lotesMateriaPrima)
    .where(gt(lotesMateriaPrima.restante, 0))
    .orderBy(asc(lotesMateriaPrima.fecha), asc(lotesMateriaPrima.id))
    .for("update");
  const productoIds = presRows.flatMap((p) => (p.productoId ? [p.productoId] : []));
  const insumoIds = presRows.flatMap((p) => (p.insumoId ? [p.insumoId] : []));
  const prods = productoIds.length
    ? await tx.select({ id: productos.id, detalle: productos.detalle }).from(productos).where(inArray(productos.id, productoIds))
    : [];
  const ins = insumoIds.length ? await tx.select({ id: insumos.id, nombre: insumos.nombre }).from(insumos).where(inArray(insumos.id, insumoIds)) : [];
  return {
    presentaciones: presentacionesFromRows(presRows, pcomps),
    formulas: formulasFromRows(fs, fcomps),
    materias: mps.map(materiaPrimaFromRow),
    lotes: lotes.map(loteFromRow),
    destinos: { productos: prods, insumos: ins },
  };
}

/** Registra una recepción dentro de una transacción ya abierta: sube el
 * stock de cada producto/insumo, consume lo nuestro FIFO de los lotes, cobra a
 * precio de fábrica lo que faltó (bloquea si la fábrica no lo pone), y crea un
 * egreso por pagar con maquila + materias de la fábrica + IVA. */
async function registrarRecepcionTx(
  tx: Tx,
  input: RecepcionFabricaInput,
  recepcionId: string,
  fecha: string,
  creadoPor: string
): Promise<{ recepcion: RecepcionFabrica; movimiento: MovimientoContable | null }> {
  const propia = !!input.propia;
  const presentacionIds = [...new Set(input.lineas.map((l) => l.presentacionId))];
  const datos = await leerParaRecepcion(tx, presentacionIds);
  const calc = calcularRecepcion(input.lineas, datos.presentaciones, datos.formulas, datos.materias, datos.lotes, datos.destinos);
  if ("error" in calc) throw new OperacionInvalida(calc.error);
  if (calc.faltantes.length) {
    throw new OperacionInvalida(
      "Falta algo que la química no pone (frascos y envases son nuestros; una materia prima necesita precio de fábrica en su ficha): " +
        calc.faltantes.map((f) => `${f.nombre} (faltan ${f.falta} ${f.unidad})`).join("; ")
    );
  }

  const proveedor = input.proveedorId ? (await tx.select().from(proveedores).where(eq(proveedores.id, input.proveedorId)).limit(1))[0] : undefined;
  const { neto, iva, total } = totalesConIva(calc.totalMaquila, calc.totalMateriasFabrica);
  const detalle = calc.lineas.map((l) => `${l.nombre} × ${l.unidades}`).join(", ");
  const movimiento: MovimientoContable | null =
    neto > 0
      ? {
          id: uidMovimientoContable(),
          tipo: "egreso",
          fecha,
          descripcion: `${propia ? "Fabricación" : "Fábrica"}: ${detalle}`,
          categoria: proveedor?.categoriaGasto || CATEGORIA_GASTO_FABRICA,
          contraparte: proveedor?.nombre,
          rutProveedor: proveedor?.rut || undefined,
          numeroFactura: input.numeroDocumento?.trim() || undefined,
          tipoDocumento: "Factura",
          monto: total,
          estado: "pendiente_pago",
          notas: `Maquila ${fmtCLP(calc.totalMaquila)} + materias primas de la fábrica ${fmtCLP(calc.totalMateriasFabrica)} = neto ${fmtCLP(neto)} + IVA ${fmtCLP(iva)}`,
          creadoEn: new Date().toISOString(),
          creadoPor,
        }
      : null;

  await tx.insert(recepcionesFabrica).values({
    id: recepcionId,
    fecha,
    proveedorId: input.proveedorId || null,
    numeroDocumento: input.numeroDocumento?.trim() || null,
    totalMaquila: calc.totalMaquila,
    totalMateriasFabrica: calc.totalMateriasFabrica,
    totalPropias: calc.totalPropias,
    propia,
    movimientoContableId: movimiento?.id ?? null,
    notas: input.notas?.trim() || null,
    creadoPor,
  });
  await tx.insert(recepcionFabricaLineas).values(
    calc.lineas.map((l, i) => ({
      id: `${recepcionId}-${i}`,
      recepcionId,
      presentacionId: l.presentacionId ?? null,
      productoId: l.productoId ?? null,
      insumoId: l.insumoId ?? null,
      nombre: l.nombre,
      unidades: l.unidades,
      maquila: l.maquila,
      materiasFabrica: l.materiasFabrica,
      propias: l.propias,
    }))
  );
  if (calc.deFabrica.length) {
    await tx.insert(recepcionFabricaMaterias).values(
      calc.deFabrica.map((d, i) => ({
        id: `${recepcionId}-f${i}`,
        recepcionId,
        materiaPrimaId: d.materiaPrimaId ?? null,
        nombre: d.nombre,
        unidad: d.unidad,
        cantidad: d.cantidad,
        precioUnitario: d.precioUnitario,
        monto: d.monto,
      }))
    );
  }
  for (const l of calc.lineas) {
    if (l.productoId) await tx.update(productos).set({ stock: sql`${productos.stock} + ${l.unidades}` }).where(eq(productos.id, l.productoId));
    else if (l.insumoId) await tx.update(insumos).set({ stock: sql`${insumos.stock} + ${l.unidades}` }).where(eq(insumos.id, l.insumoId));
  }
  for (const c of calc.consumos) {
    await tx.update(lotesMateriaPrima).set({ restante: sql`${lotesMateriaPrima.restante} - ${c.cantidad}` }).where(eq(lotesMateriaPrima.id, c.loteId));
    await tx.update(materiasPrimas).set({ stock: sql`${materiasPrimas.stock} - ${c.cantidad}` }).where(eq(materiasPrimas.id, c.materiaPrimaId));
    await tx.insert(movimientosMateriaPrima).values({
      id: `${recepcionId}-${c.loteId}`,
      materiaPrimaId: c.materiaPrimaId,
      loteId: c.loteId,
      fecha,
      tipo: "consumo",
      cantidad: -c.cantidad,
      costoUnitario: c.costoUnitario,
      recepcionId,
      notas: propia ? `Fabricación: ${detalle}` : detalle,
      creadoPor,
    });
  }
  if (movimiento) await tx.insert(movimientosContables).values(dataAccess.movimientoToRow(movimiento));

  const recepcion: RecepcionFabrica = {
    id: recepcionId,
    fecha,
    proveedorId: input.proveedorId,
    numeroDocumento: input.numeroDocumento?.trim() || undefined,
    totalMaquila: calc.totalMaquila,
    totalMateriasFabrica: calc.totalMateriasFabrica,
    totalPropias: calc.totalPropias,
    propia,
    movimientoContableId: movimiento?.id,
    notas: input.notas?.trim() || undefined,
    creadoPor,
    lineas: calc.lineas,
    deFabrica: calc.deFabrica,
  };
  return { recepcion, movimiento };
}

/** Deshace una recepción o fabricación dentro de una transacción ya abierta:
 * devuelve a sus lotes lo nuestro que consumió (y borra esos consumos del
 * historial), baja el stock que sumó en cada producto/insumo, borra su egreso
 * y la recepción. Bloquea si el egreso ya está pagado en Contabilidad.
 * No valida stock negativo: eso lo hace quien llama (ver stockNoQuedaNegativo). */
async function reversarRecepcionTx(tx: Tx, id: string) {
  const [rec] = await tx.select().from(recepcionesFabrica).where(eq(recepcionesFabrica.id, id)).for("update");
  if (!rec) throw new OperacionInvalida("Esta fabricación ya no existe: recarga la pantalla");
  if (rec.movimientoContableId) {
    const [mov] = await tx.select().from(movimientosContables).where(eq(movimientosContables.id, rec.movimientoContableId)).for("update");
    if (mov && mov.estado.startsWith("pagado")) {
      throw new OperacionInvalida("Su egreso ya está pagado en Contabilidad: déjalo por pagar ahí antes de editarla o eliminarla");
    }
    if (mov) await tx.delete(movimientosContables).where(eq(movimientosContables.id, mov.id));
  }
  const lineas = await tx.select().from(recepcionFabricaLineas).where(eq(recepcionFabricaLineas.recepcionId, id));
  for (const l of lineas) {
    if (l.productoId) await tx.update(productos).set({ stock: sql`${productos.stock} - ${l.unidades}` }).where(eq(productos.id, l.productoId));
    else if (l.insumoId) await tx.update(insumos).set({ stock: sql`${insumos.stock} - ${l.unidades}` }).where(eq(insumos.id, l.insumoId));
  }
  const consumos = await tx
    .select()
    .from(movimientosMateriaPrima)
    .where(and(eq(movimientosMateriaPrima.recepcionId, id), eq(movimientosMateriaPrima.tipo, "consumo")));
  for (const c of consumos) {
    const cantidad = -c.cantidad; // el consumo se guardó negativo
    const [lote] = c.loteId ? await tx.select({ id: lotesMateriaPrima.id }).from(lotesMateriaPrima).where(eq(lotesMateriaPrima.id, c.loteId)).for("update") : [];
    if (lote) {
      await tx.update(lotesMateriaPrima).set({ restante: sql`${lotesMateriaPrima.restante} + ${cantidad}` }).where(eq(lotesMateriaPrima.id, lote.id));
    } else {
      // El lote ya no existe: vuelve como lote nuevo al mismo costo.
      await tx.insert(lotesMateriaPrima).values({
        id: uid(),
        materiaPrimaId: c.materiaPrimaId,
        fecha: c.fecha,
        cantidad,
        restante: cantidad,
        costoUnitario: c.costoUnitario,
        notas: "Devuelto al reversar una fabricación",
        creadoPor: c.creadoPor,
      });
    }
    await tx.update(materiasPrimas).set({ stock: sql`${materiasPrimas.stock} + ${cantidad}` }).where(eq(materiasPrimas.id, c.materiaPrimaId));
  }
  await tx.delete(movimientosMateriaPrima).where(eq(movimientosMateriaPrima.recepcionId, id));
  // Cascada: líneas y detalle de lo que puso la fábrica.
  await tx.delete(recepcionesFabrica).where(eq(recepcionesFabrica.id, id));
  return { rec, movimientoContableId: rec.movimientoContableId, lineas };
}

/** Stock actual de los productos e insumos indicados (con lock). */
async function stocksDestino(tx: Tx, productoIds: string[], insumoIds: string[]) {
  const m = new Map<string, number>();
  const prods = productoIds.length ? await tx.select({ id: productos.id, stock: productos.stock }).from(productos).where(inArray(productos.id, productoIds)).for("update") : [];
  const ins = insumoIds.length ? await tx.select({ id: insumos.id, stock: insumos.stock }).from(insumos).where(inArray(insumos.id, insumoIds)).for("update") : [];
  for (const p of prods) m.set(`p:${p.id}`, p.stock);
  for (const i of ins) m.set(`i:${i.id}`, i.stock);
  return m;
}

/** Bloquea si reversar deja negativo (y más bajo que antes) el stock de algún
 * producto o insumo: ya se vendió o se usó parte de lo fabricado. */
async function stockNoQuedaNegativo(tx: Tx, antes: Map<string, number>, productoIds: string[], insumoIds: string[], nombres: Map<string, string>) {
  const despues = await stocksDestino(tx, productoIds, insumoIds);
  for (const [clave, stock] of despues) {
    const previo = antes.get(clave) ?? 0;
    if (stock < 0 && stock < previo) {
      throw new OperacionInvalida(
        `${nombres.get(clave) ?? "Un producto"} quedaría con stock ${stock}: ya se vendió o se usó parte de lo fabricado. Ajusta ese stock primero o deja menos unidades.`
      );
    }
  }
}

async function destinosActualizados(lineas: { productoId?: string | null; insumoId?: string | null }[]) {
  const db = getDb();
  const prodIds = [...new Set(lineas.flatMap((l) => (l.productoId ? [l.productoId] : [])))];
  const insIds = [...new Set(lineas.flatMap((l) => (l.insumoId ? [l.insumoId] : [])))];
  const prods = prodIds.length ? await db.select().from(productos).where(inArray(productos.id, prodIds)) : [];
  const ins = insIds.length ? await db.select().from(insumos).where(inArray(insumos.id, insIds)) : [];
  return { productos: prods.map(dataAccess.productoFromRow), insumos: ins.map(dataAccess.insumoFromRow) };
}

/** ÚNICO camino para recibir producto de la fábrica, en UNA transacción (ver
 * registrarRecepcionTx). `propia` (pestaña Fabricación) sigue el mismo camino:
 * solo cambia dónde se lista. */
export async function registrarRecepcionFabrica(
  input: RecepcionFabricaInput
): Promise<Resultado<{ recepcion: RecepcionFabrica; productos: Producto[]; insumos: Insumo[]; movimiento: MovimientoContable | null }>> {
  const sesion = await sesionActual();
  if (!sesion?.modulos.includes("fabricacion")) return SIN_ACCESO;
  if (!input.lineas.length) return { ok: false, error: "Agrega al menos una presentación" };
  const propia = !!input.propia;
  try {
    const resultado = await getDb().transaction((tx) => registrarRecepcionTx(tx, input, uid(), new Date().toISOString(), sesion.nombre));
    return { ok: true, ...resultado, ...(await destinosActualizados(resultado.recepcion.lineas)) };
  } catch (error) {
    if (error instanceof OperacionInvalida) return { ok: false, error: error.message };
    console.error("Error registrando recepción de fábrica", error);
    return { ok: false, error: `No se pudo guardar la ${propia ? "fabricación" : "recepción"}. Revisa la conexión e inténtalo de nuevo.` };
  }
}

/** Elimina una recepción o fabricación y deshace todo lo que hizo, en UNA
 * transacción: lotes y stock de materias primas, stock de productos/insumos,
 * egreso por pagar y su detalle. */
export async function eliminarRecepcionFabrica(
  id: string
): Promise<Resultado<{ productos: Producto[]; insumos: Insumo[]; movimientoEliminadoId?: string }>> {
  const sesion = await sesionActual();
  if (!sesion?.modulos.includes("fabricacion")) return SIN_ACCESO;
  try {
    const r = await getDb().transaction(async (tx) => {
      const lineas = await tx.select().from(recepcionFabricaLineas).where(eq(recepcionFabricaLineas.recepcionId, id));
      const prodIds = [...new Set(lineas.flatMap((l) => (l.productoId ? [l.productoId] : [])))];
      const insIds = [...new Set(lineas.flatMap((l) => (l.insumoId ? [l.insumoId] : [])))];
      const nombres = new Map(lineas.map((l) => [l.productoId ? `p:${l.productoId}` : `i:${l.insumoId}`, l.nombre]));
      const antes = await stocksDestino(tx, prodIds, insIds);
      const rev = await reversarRecepcionTx(tx, id);
      await stockNoQuedaNegativo(tx, antes, prodIds, insIds, nombres);
      return rev;
    });
    return { ok: true, ...(await destinosActualizados(r.lineas)), movimientoEliminadoId: r.movimientoContableId ?? undefined };
  } catch (error) {
    if (error instanceof OperacionInvalida) return { ok: false, error: error.message };
    console.error("Error eliminando recepción de fábrica", error);
    return { ok: false, error: "No se pudo eliminar. Revisa la conexión e inténtalo de nuevo." };
  }
}

/** Edita una recepción o fabricación: la deshace y la vuelve a registrar con
 * los datos nuevos (misma fecha e id), todo en UNA transacción. Si algo no
 * cuadra (faltantes, stock negativo, egreso pagado), no cambia nada. */
export async function editarRecepcionFabrica(
  id: string,
  input: RecepcionFabricaInput
): Promise<
  Resultado<{ recepcion: RecepcionFabrica; productos: Producto[]; insumos: Insumo[]; movimiento: MovimientoContable | null; movimientoEliminadoId?: string }>
> {
  const sesion = await sesionActual();
  if (!sesion?.modulos.includes("fabricacion")) return SIN_ACCESO;
  if (!input.lineas.length) return { ok: false, error: "Agrega al menos una presentación" };
  try {
    const r = await getDb().transaction(async (tx) => {
      const lineasViejas = await tx.select().from(recepcionFabricaLineas).where(eq(recepcionFabricaLineas.recepcionId, id));
      const presIds = [...new Set(input.lineas.map((l) => l.presentacionId))];
      const presRows = presIds.length ? await tx.select().from(presentaciones).where(inArray(presentaciones.id, presIds)) : [];
      const todas = [...lineasViejas, ...presRows];
      const prodIds = [...new Set(todas.flatMap((l) => (l.productoId ? [l.productoId] : [])))];
      const insIds = [...new Set(todas.flatMap((l) => (l.insumoId ? [l.insumoId] : [])))];
      const nombres = new Map(lineasViejas.map((l) => [l.productoId ? `p:${l.productoId}` : `i:${l.insumoId}`, l.nombre]));
      const antes = await stocksDestino(tx, prodIds, insIds);
      const rev = await reversarRecepcionTx(tx, id);
      const nueva = await registrarRecepcionTx(tx, { ...input, propia: rev.rec.propia }, id, rev.rec.fecha, rev.rec.creadoPor || sesion.nombre);
      await stockNoQuedaNegativo(tx, antes, prodIds, insIds, nombres);
      return { ...nueva, movimientoEliminadoId: rev.movimientoContableId ?? undefined, lineasViejas };
    });
    const { lineasViejas, ...resto } = r;
    return { ok: true, ...resto, ...(await destinosActualizados([...lineasViejas, ...r.recepcion.lineas])) };
  } catch (error) {
    if (error instanceof OperacionInvalida) return { ok: false, error: error.message };
    console.error("Error editando recepción de fábrica", error);
    return { ok: false, error: "No se pudo guardar el cambio. Revisa la conexión e inténtalo de nuevo." };
  }
}
