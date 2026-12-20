import "server-only";

import { and, eq, inArray, notLike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, cupones, ingresos, ventas } from "@/db/schema";
import type { Cupon } from "@/types";
import { KEYS_PROMOS_LAVADOS, PREFIJO_VALE_TIENDA, PROMO_VIP_KEY, diaCaja, finDelDiaSantiago, generarCodigoCupon, normPlate, uid } from "@/lib/helpers";
import { esRegaloFidelidad } from "@/lib/helpers/fidelidad";
import { upsertRows } from "./shared";

type CuponRow = typeof cupones.$inferSelect;

/** Qué cupones son de una cuenta del portal cliente: los atados a su correo y
 * los de un pack de lavados (Promo 2/5 Lavados) de alguna de sus patentes (el porqué, en
 * cuponesDeLaCuenta de /api/cliente/mi-cuenta). Compartido con
 * /ocultar-cupon, para que solo se pueda eliminar lo que la cuenta ve. */
export function cuponesDeLaCuentaWhere(email: string, clienteIds: string[]) {
  const porEmail = sql`lower(${cupones.email}) = ${email.trim().toLowerCase()}`;
  if (!clienteIds.length) return porEmail;
  const patentesCuenta = sql`ARRAY(SELECT ${clientes.patente} FROM ${clientes} WHERE ${inArray(clientes.id, clienteIds)})`;
  return or(
    porEmail,
    and(inArray(cupones.nombreLote, KEYS_PROMOS_LAVADOS), sql`jsonb_exists_any(${cupones.patentesAutorizadas}, ${patentesCuenta})`),
    // El libre de la Promo 5 Tickets VIP no tiene patente autorizada: es de la
    // cuenta por la patente que lo compró (patenteAsignada).
    and(eq(cupones.nombreLote, PROMO_VIP_KEY), sql`${cupones.patenteAsignada} = ANY(${patentesCuenta})`)
  );
}

/** Descuentos sin usar atados a esta patente, sola o en una lista (ver
 * patentesDeDescuento). Cuál corresponde lo decide cuponDescuentoDePatente. */
export function descuentosDePatenteWhere(patente: string) {
  return and(
    eq(cupones.tipo, "descuento"),
    eq(cupones.usado, false),
    or(eq(cupones.patenteAsignada, patente), sql`jsonb_exists(${cupones.patentesAutorizadas}, ${patente})`)
  );
}

export function cuponToRow(c: Cupon): typeof cupones.$inferInsert {
  return {
    id: c.id,
    codigo: c.codigo,
    nombreLote: c.nombreLote,
    valor: c.valor || 0,
    numeroLote: c.numeroLote || 1,
    totalLote: c.totalLote || 1,
    fechaCaducidad: c.fechaCaducidad,
    usado: c.usado || false,
    patenteUso: c.patenteUso || null,
    fechaUso: c.fechaUso || null,
    operadorUso: c.operadorUso || null,
    creadoEn: c.creadoEn,
    creadoPor: c.creadoPor || null,
    tipo: c.tipo || "vale",
    patenteAsignada: c.patenteAsignada || null,
    esPorcentaje: c.esPorcentaje || false,
    rut: c.rut || null,
    patentesAutorizadas: c.patentesAutorizadas?.length ? c.patentesAutorizadas : null,
    unCuponPorPatente: c.unCuponPorPatente || false,
    unUsoPorPatente: c.unUsoPorPatente || false,
    patentesUsadas: c.patentesUsadas?.length ? c.patentesUsadas : null,
    soloClientesNuevos: c.soloClientesNuevos || false,
    canal: c.canal || "ambos",
    email: c.email || null,
    validoDesde: c.validoDesde || null,
    diasSemana: c.diasSemana?.length ? c.diasSemana : null,
  };
}

export function cuponFromRow(r: CuponRow): Cupon {
  return {
    id: r.id,
    codigo: r.codigo,
    nombreLote: r.nombreLote,
    valor: r.valor || 0,
    numeroLote: r.numeroLote || 1,
    totalLote: r.totalLote || 1,
    fechaCaducidad: r.fechaCaducidad,
    usado: r.usado || false,
    patenteUso: r.patenteUso || undefined,
    fechaUso: r.fechaUso || undefined,
    operadorUso: r.operadorUso || undefined,
    creadoEn: r.creadoEn,
    creadoPor: r.creadoPor || undefined,
    tipo: (r.tipo as Cupon["tipo"]) || "vale",
    patenteAsignada: r.patenteAsignada || undefined,
    esPorcentaje: r.esPorcentaje || false,
    rut: r.rut || undefined,
    patentesAutorizadas: r.patentesAutorizadas?.length ? r.patentesAutorizadas : undefined,
    unCuponPorPatente: r.unCuponPorPatente || false,
    unUsoPorPatente: r.unUsoPorPatente || false,
    patentesUsadas: r.patentesUsadas?.length ? r.patentesUsadas : undefined,
    soloClientesNuevos: r.soloClientesNuevos || false,
    canal: (r.canal as Cupon["canal"]) || "ambos",
    email: r.email || undefined,
    validoDesde: r.validoDesde || undefined,
    diasSemana: r.diasSemana?.length ? r.diasSemana : undefined,
  };
}

export async function upsertCupones(rows: Cupon[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    await upsertRows(cupones, cupones.id, rows.map(cuponToRow));
    return true;
  } catch (error) {
    console.error("Error guardando cupones", error);
    return false;
  }
}

/** Emite (o reutiliza) el cupón "descuento" de bienvenida atado a una patente.
 *
 * Si esa patente ya tiene un descuento pendiente y vigente lo devuelve tal
 * cual en vez de emitir otro: pasar dos veces por el flujo —o una vez por
 * cada canal, el bot de WhatsApp y el pop-up de la landing— no puede
 * multiplicar descuentos. La búsqueda es a propósito por patente y no por
 * lote: son la misma promoción de primera vez, solo cambia por dónde entró.
 *
 * `nombreLote`/`creadoPor` son lo único que distingue el canal, para poder
 * separarlos después en B2B/Tickets. Vive acá y no en @/lib/whatsapp/router
 * (donde nació) justo porque ya la usan los dos canales. */
export async function emitirCuponDescuentoPrimeraVez(opts: {
  patente: string;
  valor: number;
  diasValidez: number;
  nombreLote: string;
  creadoPor: string;
}): Promise<Cupon> {
  const db = getDb();
  const ahora = new Date();
  const [pendiente] = await db
    .select()
    .from(cupones)
    .where(
      and(
        descuentosDePatenteWhere(opts.patente),
        // Su vale de una devolución de la tienda no es el de bienvenida.
        notLike(cupones.nombreLote, `${PREFIJO_VALE_TIENDA}%`)
      )
    )
    .limit(1);
  if (pendiente && new Date(pendiente.fechaCaducidad) > ahora) {
    return cuponFromRow(pendiente);
  }

  const existentesRows = await db.select({ codigo: cupones.codigo }).from(cupones);
  const codigo = generarCodigoCupon(new Set(existentesRows.map((r) => r.codigo)));

  const nuevo: Cupon = {
    id: uid(),
    codigo,
    nombreLote: opts.nombreLote,
    valor: opts.valor,
    numeroLote: 1,
    totalLote: 1,
    fechaCaducidad: finDelDiaSantiago(new Date(ahora.getTime() + opts.diasValidez * 86400000)),
    usado: false,
    creadoEn: ahora.toISOString(),
    creadoPor: opts.creadoPor,
    tipo: "descuento",
    patenteAsignada: opts.patente,
  };
  await upsertCupones([nuevo]);
  return nuevo;
}

/** Si la patente ya recibió (link) o usó (código) alguna vez un cupón de
 * amigo. Un cliente actual puede entrar por un referido, pero una sola vez: si
 * no, dos clientes se invitan uno al otro en cada lavado y los dos cobran premio. */
export async function patenteYaFueReferida(patente: string): Promise<boolean> {
  const [fila] = await getDb()
    .select({ id: cupones.id })
    .from(cupones)
    .where(
      and(
        or(eq(cupones.patenteAsignada, patente), eq(cupones.patenteUso, patente)),
        sql`${cupones.nombreLote} LIKE 'Referido - %'`
      )
    )
    .limit(1);
  return !!fila;
}

export async function deleteCupones(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  // El regalo de fidelidad no se borra, se anula: sin su fila, la tarjeta llena
  // emitiría otro (ver emitirRegalosFidelidad).
  const regalos = ids.filter((id) => esRegaloFidelidad({ id }));
  const resto = ids.filter((id) => !esRegaloFidelidad({ id }));
  try {
    if (regalos.length) {
      await getDb()
        .update(cupones)
        .set({ usado: true, operadorUso: "Anulado" })
        .where(and(inArray(cupones.id, regalos), eq(cupones.usado, false)));
    }
    if (resto.length) await getDb().delete(cupones).where(inArray(cupones.id, resto));
    return true;
  } catch (error) {
    console.error("Error eliminando cupones", error);
    return false;
  }
}

/** Cupones "descuento" de un lote, sin usar y vigentes, atados a alguna de
 * estas patentes. Lo usa el reintento del masivo de SMS para reenviar el
 * mismo cupón a quien le falló el envío en vez de emitirle otro. */
export async function cuponesVigentesDeLote(nombreLote: string, patentes: string[]): Promise<Cupon[]> {
  if (!patentes.length) return [];
  const rows = await getDb()
    .select()
    .from(cupones)
    .where(
      and(
        eq(cupones.nombreLote, nombreLote),
        inArray(cupones.patenteAsignada, patentes),
        eq(cupones.usado, false),
        sql`${cupones.fechaCaducidad} > now()`
      )
    );
  return rows.map(cuponFromRow);
}

export async function obtenerCuponPorCodigo(codigo: string): Promise<Cupon | null> {
  const [row] = await getDb().select().from(cupones).where(eq(cupones.codigo, codigo)).limit(1);
  return row ? cuponFromRow(row) : null;
}

/** El ticket quedó usado hoy por esta patente, pero sin el lavado ni la venta
 * que lo gastó: el mesón guarda primero el ticket y después el ingreso (ver
 * commitInterno en AppContext), y la red se cortó entremedio. */
export async function canjeQuedoAMedias(c: Cupon, patente: string): Promise<boolean> {
  if (!c.usado || c.tipo === "descuento" || !c.fechaUso || normPlate(c.patenteUso) !== normPlate(patente)) return false;
  if (diaCaja(c.fechaUso) !== diaCaja(new Date().toISOString())) return false;
  const db = getDb();
  const [conIngreso, conVenta] = await Promise.all([
    db.select({ id: ingresos.id }).from(ingresos).where(eq(ingresos.cuponCodigo, c.codigo)).limit(1),
    db.select({ id: ventas.id }).from(ventas).where(eq(ventas.cuponCodigo, c.codigo)).limit(1),
  ]);
  return !conIngreso.length && !conVenta.length;
}
