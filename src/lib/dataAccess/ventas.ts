import "server-only";

import { and, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/db";
import { cobrosOneclick, comprasOneclick, pagosWebpay, pagosWebpayItems, ventas } from "@/db/schema";
import { atribuirVentasCtwa } from "@/lib/atribucion/ctwaGuardar";
import { MINUTOS_BLOQUEO_PLAN_DUPLICADO, TIPOS_VENTA_PLAN, esVentaAutomatica, esVentaUpgradeLavado, upgradeYaComprado } from "@/lib/helpers";
import { emitirFacturasAutomaticas } from "@/lib/facturacion";
import { evaluarReglasCorreoPorVenta } from "@/lib/mailing/reglas";
import { evaluarReglasPorVenta } from "@/lib/whatsapp/reglas";
import type { Venta } from "@/types";
import { upsertRows } from "./shared";

type VentaRow = typeof ventas.$inferSelect;

export function ventaToRow(v: Venta): typeof ventas.$inferInsert {
  return {
    id: v.id,
    // "" representa "sin cliente" (lavado sin registro, Venta Empresa) en
    // memoria — se normaliza a NULL real para poder agregar una FK a
    // clientes sin romper esos flujos (ver supabase/add-foreign-keys.sql).
    clienteId: v.clienteId || null,
    patente: v.patente,
    nombre: v.nombre,
    plan: v.plan || "",
    precio: v.precio || 0,
    tipo: v.tipo,
    fecha: v.fecha,
    creadoPor: v.creadoPor || null,
    metodoPago: v.metodoPago || null,
    ordenCompra: v.ordenCompra || null,
    voucher: v.voucher || null,
    horaEntrega: v.horaEntrega || null,
    fechaEntrega: v.fechaEntrega || null,
    citaId: v.citaId || null,
    cantidadItems: v.cantidadItems || 1,
    notas: v.notas || null,
    estadoPago: v.estadoPago || null,
    montoCobrado: v.montoCobrado ?? null,
    esServicioAdicional: v.esServicioAdicional || false,
    tipoDocumento: v.tipoDocumento || null,
    razonSocial: v.razonSocial || null,
    rut: v.rut || null,
    direccion: v.direccion || null,
    giro: v.giro || null,
    email: v.email || null,
    viaCupon: v.viaCupon || false,
    cuponCodigo: v.cuponCodigo || null,
    facturaEmitida: v.facturaEmitida || false,
    canjeadaEn: v.canjeadaEn || null,
  };
}

export function ventaFromRow(r: VentaRow): Venta {
  return {
    id: r.id,
    clienteId: r.clienteId || "",
    patente: r.patente,
    nombre: r.nombre,
    plan: r.plan || "",
    precio: r.precio || 0,
    tipo: r.tipo,
    fecha: r.fecha,
    creadoPor: r.creadoPor || undefined,
    metodoPago: (r.metodoPago as Venta["metodoPago"]) || undefined,
    ordenCompra: r.ordenCompra || undefined,
    voucher: r.voucher || undefined,
    horaEntrega: r.horaEntrega || undefined,
    fechaEntrega: r.fechaEntrega || undefined,
    citaId: r.citaId || undefined,
    cantidadItems: r.cantidadItems || undefined,
    notas: r.notas || undefined,
    estadoPago: (r.estadoPago as Venta["estadoPago"]) || undefined,
    montoCobrado: r.montoCobrado === null || r.montoCobrado === undefined ? undefined : r.montoCobrado,
    esServicioAdicional: r.esServicioAdicional || undefined,
    tipoDocumento: (r.tipoDocumento as Venta["tipoDocumento"]) || undefined,
    razonSocial: r.razonSocial || undefined,
    rut: r.rut || undefined,
    direccion: r.direccion || undefined,
    giro: r.giro || undefined,
    email: r.email || undefined,
    viaCupon: r.viaCupon || undefined,
    cuponCodigo: r.cuponCodigo || undefined,
    facturaEmitida: r.facturaEmitida || undefined,
    // Tampoco va en ventaToRow: solo lo escribe marcarFacturaEmitida.
    facturaFolio: r.facturaFolio ?? undefined,
    // Igual: solo lo escribe la emisión de la nota de crédito.
    notaCreditoFolio: r.notaCreditoFolio ?? undefined,
    canjeadaEn: r.canjeadaEn || undefined,
    // No va en ventaToRow a propósito: lo escribe /inscripcion/retorno y la
    // app nunca debe pisarlo al re-guardar la venta.
    operadorQr: r.operadorQr || undefined,
  };
}

export async function ventasPorIds(ids: string[]): Promise<Venta[]> {
  if (!ids.length) return [];
  return (await getDb().select().from(ventas).where(inArray(ventas.id, ids))).map(ventaFromRow);
}

export async function ventasPorFolio(folio: number): Promise<Venta[]> {
  return (await getDb().select().from(ventas).where(eq(ventas.facturaFolio, folio))).map(ventaFromRow);
}

/** Reserva las ventas para emitirles factura: las marca emitidas en un solo
 * UPDATE condicional y devuelve las que logró tomar. Dos emisiones a la vez
 * (la automática al vender y el botón del cierre) no pueden tomar la misma
 * venta, así que no sale una factura duplicada al SII. */
export async function reservarVentasFactura(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const filas = await getDb()
    .update(ventas)
    .set({ facturaEmitida: true })
    .where(and(inArray(ventas.id, ids), eq(ventas.facturaEmitida, false)))
    .returning({ id: ventas.id });
  return filas.map((f) => f.id);
}

/** Devuelve a pendientes las ventas reservadas cuya emisión falló. */
export async function liberarVentasFactura(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await getDb().update(ventas).set({ facturaEmitida: false }).where(and(inArray(ventas.id, ids), isNull(ventas.facturaFolio)));
}

/** Solo prende factura_emitida: lo usa la emisión por SimpleFactura, que no
 * debe re-escribir el resto de la fila. */
export async function marcarFacturaEmitida(ids: string[], folio: number): Promise<boolean> {
  try {
    await getDb().update(ventas).set({ facturaEmitida: true, facturaFolio: folio }).where(inArray(ventas.id, ids));
    return true;
  } catch (error) {
    console.error("Error marcando factura emitida", error);
    return false;
  }
}

/** Reserva la factura para anularla: deja nota_credito_folio en 0 en un solo
 * UPDATE condicional. false si ya tiene nota de crédito (o se está emitiendo):
 * dos clics no anulan la misma factura dos veces ante el SII. */
export async function reservarNotaCredito(facturaFolio: number): Promise<boolean> {
  const filas = await getDb()
    .update(ventas)
    .set({ notaCreditoFolio: 0 })
    .where(and(eq(ventas.facturaFolio, facturaFolio), isNull(ventas.notaCreditoFolio)))
    .returning({ id: ventas.id });
  return filas.length > 0;
}

/** Libera la reserva (folio = null) o guarda el folio de la nota emitida. */
export async function marcarNotaCredito(facturaFolio: number, folio: number | null): Promise<boolean> {
  try {
    await getDb().update(ventas).set({ notaCreditoFolio: folio }).where(eq(ventas.facturaFolio, facturaFolio));
    return true;
  } catch (error) {
    console.error("Error guardando nota de crédito", error);
    return false;
  }
}

/** true si el upsert intenta reclasificar una venta que registró sola la
 * plataforma (ver esVentaAutomatica en @/lib/helpers): cambiarle el tipo, el
 * medio de pago o el monto a un cobro Webpay/Oneclick/WooCommerce, o a un lote
 * de Venta Empresa. Ninguna de esas cosas puede ser la corrección de un error
 * humano —nadie tipeó esa venta—, así que el bloqueo vive acá, en la base, y
 * no depende de qué pantalla escriba. Lo que sí se sigue actualizando en una
 * venta web:
 * facturaEmitida y canjeadaEn. `creadoPor` entra en la comparación para que no
 * se pueda "blanquear" una venta automática antes de reclasificarla, y siempre
 * se compara contra la fila guardada, nunca contra lo que manda el cliente. */
export async function reclasificaVentaAutomatica(rows: Venta[]): Promise<boolean> {
  const previas = new Map((await ventasPorIds(rows.map((r) => r.id))).map((v) => [v.id, v]));
  return rows.some((r) => {
    const previa = previas.get(r.id);
    if (!previa || !esVentaAutomatica(previa)) return false;
    return (
      r.tipo !== previa.tipo || r.metodoPago !== previa.metodoPago || r.precio !== previa.precio || r.creadoPor !== previa.creadoPor
    );
  });
}

/**
 * true si alguna de las filas nuevas es una venta de plan TIPEADA POR UNA
 * PERSONA para un cliente que ya tiene otra venta de plan guardada dentro de
 * la ventana (ver MINUTOS_BLOQUEO_PLAN_DUPLICADO en @/lib/helpers).
 *
 * Es el backstop del bloqueo que usePlanActions ya hace en pantalla: ese mira
 * el `data.ventas` del navegador, así que no ve la venta que acaba de hacer
 * OTRO operador en otra máquina — que es exactamente como pasó con JPBX89
 * (jul-2026: dos "Plan nuevo" con 4 minutos de diferencia, uno de Verónica y
 * otro de Cristian). Este mira la base, así que cubre las dos.
 *
 * Solo bloquea lo manual, a propósito: rechazar acá un cobro que Transbank ya
 * procesó (Webpay, Oneclick, webhook de WooCommerce — ver esVentaAutomatica)
 * dejaría la plata cobrada al cliente y sin venta registrada, que es peor que
 * el duplicado que se quiere evitar.
 */
export async function duplicaVentaPlanReciente(rows: Venta[]): Promise<boolean> {
  const manuales = rows.filter((v) => v.clienteId && TIPOS_VENTA_PLAN.has(v.tipo) && !esVentaAutomatica(v));
  if (!manuales.length) return false;
  const tiposPlan = [...TIPOS_VENTA_PLAN];
  for (const v of manuales) {
    const hasta = new Date(v.fecha);
    const desde = new Date(hasta.getTime() - MINUTOS_BLOQUEO_PLAN_DUPLICADO * 60_000);
    const [previa] = await getDb()
      .select({ id: ventas.id })
      .from(ventas)
      .where(
        and(
          // ne() sobre el propio id: un reintento del mismo commit manda la
          // misma fila, y sin esto se bloquearía a sí mismo.
          ne(ventas.id, v.id),
          eq(ventas.clienteId, v.clienteId),
          inArray(ventas.tipo, tiposPlan),
          gte(ventas.fecha, desde.toISOString()),
          lte(ventas.fecha, hasta.toISOString())
        )
      )
      .limit(1);
    if (previa) return true;
  }
  return false;
}

/** Corre `fn` con las ventas del cliente recién leídas y el candado de SU
 * upgrade tomado hasta que termine: dos compras del mismo upgrade se atienden
 * de a una, y la segunda ya ve la venta de la primera. `fn` puede escribir con
 * otra conexión (aplicarRetornoWebpay lo hace): el candado no bloquea filas.
 * Si en 15 s no le toca, falla antes de correr `fn`. */
export async function conCandadoUpgrade<T>(clienteId: string, fn: (ventasCliente: Venta[]) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`set local lock_timeout = '15s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"upgrade:" + clienteId}))`);
    return fn((await tx.select().from(ventas).where(eq(ventas.clienteId, clienteId))).map(ventaFromRow));
  });
}

/**
 * true si alguna de las filas es un upgrade del lavado único NUEVO para un
 * lavado que ya lo tiene: lo compró en la web, o en otro equipo, mientras el
 * mesón seguía con la pantalla de antes. La misma idea que
 * duplicaVentaPlanReciente, pero sin ventana: el upgrade va una vez por lavado.
 * Espera el candado, así que un pago web a medio confirmar se ve terminado.
 */
export async function duplicaUpgradeLavado(rows: Venta[]): Promise<boolean> {
  for (const v of rows.filter((r) => r.clienteId && esVentaUpgradeLavado(r.tipo))) {
    const repetida = await conCandadoUpgrade(v.clienteId, async (previas) =>
      // La que ya está guardada se está editando o reintentando, no duplicando.
      previas.some((p) => p.id === v.id) ? false : !!upgradeYaComprado(previas, v.clienteId)
    );
    if (repetida) return true;
  }
  return false;
}

export async function insertVentas(rows: Venta[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    await getDb().insert(ventas).values(rows.map(ventaToRow));
    // after() (no un simple fire-and-forget): evalúa reglas de WhatsApp y de
    // correo (ver @/lib/whatsapp/reglas, @/lib/mailing/reglas) sin retrasar
    // la respuesta, pero garantizando que Vercel mantenga la función viva
    // hasta que termine — un `.catch()` sin await se cortaba a medio camino
    // no pocas veces (la función se congelaba apenas se mandaba la
    // respuesta), dejando el disparo pegado en "programado" para siempre.
    // Esto es solo el único choke point de ventas REALMENTE nuevas (a
    // diferencia de upsertVentas, usado para ediciones) y cubre todas las
    // vías (operador, Webpay, Oneclick, B2B) — un error de Meta/WhatsApp o
    // del proveedor de correo acá nunca debe hacer fallar la venta que ya se
    // guardó.
    after(() => evaluarReglasPorVenta(rows).catch((error) => console.error("Error evaluando reglas de WhatsApp por venta", error)));
    after(() => evaluarReglasCorreoPorVenta(rows).catch((error) => console.error("Error evaluando reglas de correo por venta", error)));
    // Misma idea para la atribución de los anuncios Click-to-WhatsApp: le pasa
    // el anuncio del cliente a su primera venta desde el clic y le avisa a Meta
    // (ver @/lib/atribucion/ctwaGuardar). Es marketing: no puede retrasar ni
    // hacer fallar una venta ya guardada.
    after(() => atribuirVentasCtwa(rows).catch((error) => console.error("Error atribuyendo la venta al anuncio de WhatsApp", error)));
    // Factura automática del mesón: el receptor sale de la ficha, no de la
    // fila (la arma el navegador). Las automáticas (Webpay, Oneclick, Pack
    // Empresa) se facturan desde su propio camino de servidor, con los datos
    // que ese camino validó; aquí se saltan.
    const delMeson = rows.filter((v) => !esVentaAutomatica(v)).map((v) => v.id);
    if (delMeson.length) {
      after(() => emitirFacturasAutomaticas(delMeson, { soloFicha: true }).catch((error) => console.error("Error emitiendo factura automática", error)));
    }
    return true;
  } catch (error) {
    console.error("Error guardando ventas", error);
    return false;
  }
}

// A diferencia de insertVentas (solo altas), esto permite actualizar una
// venta ya guardada — necesario para completar el pago de un saldo pendiente
// al retirar el vehículo (ver cambiarStatusCita en ServiciosAdicionalesView).
export async function upsertVentas(rows: Venta[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    // La factura se emite en el server (ver @/lib/facturacion) y la pantalla
    // que edita la venta puede traerla todavía como no emitida: guardar esa
    // copia no puede apagar la marca, o el cierre la ofrecería de nuevo y
    // saldría una factura duplicada.
    const emitidas = new Set(
      (await getDb().select({ id: ventas.id }).from(ventas).where(and(inArray(ventas.id, rows.map((r) => r.id)), eq(ventas.facturaEmitida, true)))).map(
        (r) => r.id
      )
    );
    await upsertRows(ventas, ventas.id, rows.map((r) => ventaToRow(emitidas.has(r.id) ? { ...r, facturaEmitida: true } : r)));
    return true;
  } catch (error) {
    console.error("Error actualizando ventas", error);
    return false;
  }
}

// Borra también el pago Transbank (Webpay Plus u Oneclick) que haya generado
// la venta, si tuvo uno: las tablas de pago guardan `ventaId` con onDelete
// "set null", así que sin este paso previo quedarían filas huérfanas en vez
// de desaparecer junto con el servicio que las originó.
//
// `pagosWebpay.ventaId` solo queda seteado en compras legacy de un solo ítem
// (antes de existir `pagosWebpayItems`) — ahí sí se borra la fila entera. Una
// compra por carrito guarda el `ventaId` en `pagosWebpayItems`; borrar una de
// esas ventas borra solo su fila de ítem, dejando intacta la fila padre de
// `pagosWebpay` (que sigue siendo el registro fiel de lo que Transbank cobró
// en total, aunque se corrija un ítem después).
export async function deleteVentas(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  try {
    const db = getDb();
    await db.delete(pagosWebpay).where(inArray(pagosWebpay.ventaId, ids));
    await db.delete(pagosWebpayItems).where(inArray(pagosWebpayItems.ventaId, ids));
    await db.delete(cobrosOneclick).where(inArray(cobrosOneclick.ventaId, ids));
    await db.delete(comprasOneclick).where(inArray(comprasOneclick.ventaId, ids));
    await db.delete(ventas).where(inArray(ventas.id, ids));
    return true;
  } catch (error) {
    console.error("Error eliminando ventas", error);
    return false;
  }
}
