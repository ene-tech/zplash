import { describe, expect, it } from "vitest";
import { TIPO_VENTA_PRODUCTOS, TIPO_VENTA_REEMBOLSO } from "@/lib/helpers";
import type { Cliente, Venta, VentaItem } from "@/types";
import { documentoDeVenta, esVentaDeTienda, filasResumenPos, filasVentasPos, ventasPosDelPeriodo } from "./exportExcel";

const venta = (id: string, tipo: string, fecha: string, extra: Partial<Venta> = {}): Venta => ({
  id,
  clienteId: "",
  patente: "",
  nombre: "Invitado",
  plan: "",
  precio: 0,
  tipo,
  fecha,
  creadoPor: "Ana",
  metodoPago: "efectivo",
  ...extra,
});

const item = (ventaId: string, i: number, sku: string, cantidad: number, precioUnitario: number): VentaItem => ({
  id: `${ventaId}-${i}`,
  ventaId,
  productoId: `p-${sku}`,
  sku,
  detalle: `Producto ${sku}`,
  cantidad,
  precioUnitario,
});

describe("ventasPosDelPeriodo", () => {
  it("toma ventas de productos y reembolsos del período, nada más", () => {
    const ventas = [
      venta("v1", TIPO_VENTA_PRODUCTOS, "2026-10-15T15:00:00Z"),
      venta("v2", TIPO_VENTA_REEMBOLSO, "2026-10-15T16:00:00Z"),
      venta("v3", "Lavado único", "2026-10-15T16:00:00Z"),
      venta("v4", TIPO_VENTA_PRODUCTOS, "2026-10-10T15:00:00Z"),
    ];
    expect(ventasPosDelPeriodo(ventas, "2026-10-15", "2026-10-15").map((v) => v.id)).toEqual(["v1", "v2"]);
  });
});

describe("esVentaDeTienda", () => {
  it("separa tienda de túnel: productos y devoluciones con líneas van a la tienda", () => {
    const conLineas = new Set(["reembolso-v1-1"]);
    expect(esVentaDeTienda(venta("v1", TIPO_VENTA_PRODUCTOS, "2026-10-15T15:00:00Z"), conLineas)).toBe(true);
    expect(esVentaDeTienda(venta("reembolso-v1-1", TIPO_VENTA_REEMBOLSO, "2026-10-15T15:00:00Z"), conLineas)).toBe(true);
    expect(esVentaDeTienda(venta("reembolso-p9", TIPO_VENTA_REEMBOLSO, "2026-10-15T15:00:00Z"), conLineas)).toBe(false);
    expect(esVentaDeTienda(venta("p9", "Lavado único", "2026-10-15T15:00:00Z"), conLineas)).toBe(false);
  });
});

describe("filasResumenPos", () => {
  it("dice cuánto vendió cada vendedor, neto de sus devoluciones", () => {
    const ventas = [
      venta("v1", TIPO_VENTA_PRODUCTOS, "2026-10-15T15:00:00Z", { precio: 2000 }),
      venta("v2", TIPO_VENTA_PRODUCTOS, "2026-10-15T17:00:00Z", { precio: 5000, creadoPor: "Luis", metodoPago: "tarjeta" }),
      venta("reembolso-v1-1", TIPO_VENTA_REEMBOLSO, "2026-10-15T18:00:00Z", { precio: -1000 }),
    ];
    const items = [
      item("v1", 0, "A", 2, 1000),
      item("v2", 0, "B", 1, 5000),
      item("reembolso-v1-1", 0, "A", -1, 1000),
    ];
    const filas = filasResumenPos(ventas, items, "2026-10-15");
    expect(filas.slice(1, 5)).toEqual([
      ["Período", "2026-10-15"],
      ["Tickets", 2],
      ["Devoluciones", 1],
      ["Total vendido (neto de devoluciones)", 6000],
    ]);
    const i = filas.findIndex((f) => f[0] === "Vendido por cada vendedor");
    expect(filas.slice(i + 1)).toEqual([
      ["Luis", 5000],
      ["Ana", 1000],
    ]);
  });

  it("suma lo cobrado, no el precio de lista: regalo, descuento y vale a favor", () => {
    const ventas = [
      // Pagada entera con el regalo de la tarjeta.
      venta("v1", TIPO_VENTA_PRODUCTOS, "2026-12-20T15:00:00Z", { precio: 0, metodoPago: undefined }),
      // Dos productos y un vale de $2.000: se reparte en proporción.
      venta("v2", TIPO_VENTA_PRODUCTOS, "2026-12-20T16:00:00Z", { precio: 8000 }),
      // Devolución con vale a favor: no sale plata de la caja.
      venta("reembolso-v9-1", TIPO_VENTA_REEMBOLSO, "2026-12-20T17:00:00Z", { precio: 0, metodoPago: undefined }),
    ];
    const items = [
      item("v1", 0, "A", 1, 7990),
      item("v2", 0, "A", 1, 7000),
      item("v2", 1, "B", 1, 3000),
      item("reembolso-v9-1", 0, "B", -1, 3000),
    ];
    expect(filasResumenPos(ventas, items, "2026-12-20")[4]).toEqual(["Total vendido (neto de devoluciones)", 8000]);

    const filas = filasVentasPos(ventas, items);
    expect(filas.slice(2, 5)).toEqual([
      ["A", "Producto A", 2, 5600],
      ["B", "Producto B", 0, 2400],
      ["", "Total", 2, 8000],
    ]);
    const i = filas.findIndex((f) => f[0] === "Fecha");
    expect(filas.slice(i + 1).map((f) => [f[1], f[11], f[12]])).toEqual([
      ["v1", 7990, 0],
      ["v2", 7000, 5600],
      ["v2", 3000, 2400],
      ["reembolso-v9-1", -3000, 0],
    ]);
  });

  it("el redondeo del descuento no descuadra la venta", () => {
    const ventas = [venta("v1", TIPO_VENTA_PRODUCTOS, "2026-12-20T15:00:00Z", { precio: 2000 })];
    const items = [item("v1", 0, "A", 1, 1000), item("v1", 1, "B", 1, 1000), item("v1", 2, "C", 1, 1000)];
    const filas = filasVentasPos(ventas, items);
    expect(filas.slice(2, 6)).toEqual([
      ["A", "Producto A", 1, 667],
      ["B", "Producto B", 1, 667],
      ["C", "Producto C", 1, 666],
      ["", "Total", 3, 2000],
    ]);
  });
});

describe("filasVentasPos", () => {
  it("resume por producto neto de devoluciones y detalla cada línea", () => {
    const ventas = [
      venta("v2", TIPO_VENTA_PRODUCTOS, "2026-10-15T17:00:00Z", { precio: 1000, creadoPor: "Luis", metodoPago: "tarjeta" }),
      venta("v1", TIPO_VENTA_PRODUCTOS, "2026-10-15T15:00:00Z", { precio: 7000 }),
      venta("reembolso-v1-1", TIPO_VENTA_REEMBOLSO, "2026-10-15T18:00:00Z", { precio: -1000 }),
    ];
    const items = [
      item("v1", 0, "A", 2, 1000),
      item("v1", 1, "B", 1, 5000),
      item("v2", 0, "A", 1, 1000),
      item("reembolso-v1-1", 0, "A", -1, 1000),
      item("otra-venta", 0, "C", 9, 9),
    ];
    const filas = filasVentasPos(ventas, items);

    expect(filas.slice(0, 5)).toEqual([
      ["Productos vendidos"],
      ["SKU", "Producto", "Cantidad", "Monto"],
      ["B", "Producto B", 1, 5000],
      ["A", "Producto A", 2, 2000],
      ["", "Total", 3, 7000],
    ]);
    expect(filas.slice(6, 10)).toEqual([
      ["Ventas por vendedor"],
      ["Vendedor", "Tickets", "Devoluciones", "Unidades", "Efectivo", "Tarjetas GETNET", "Total"],
      ["Ana", 1, 1, 2, 6000, 0, 6000],
      ["Luis", 1, 0, 1, 0, 1000, 1000],
    ]);
    expect(filas[10]).toEqual(["Total", 2, 1, 3, 6000, 1000, 7000]);
    expect(filas[12]).toEqual(["Detalle de ventas POS (2 tickets)"]);
    const detalle = filas.slice(14);
    expect(detalle.map((f) => [f[1], f[2], f[3], f[4], f[7], f[11]])).toEqual([
      ["v1", "Venta", "Boleta", "Ana", "A", 2000],
      ["v1", "Venta", "Boleta", "Ana", "B", 5000],
      ["v2", "Venta", "Boleta", "Luis", "A", 1000],
      ["reembolso-v1-1", "Devolución", "Boleta", "Ana", "A", -1000],
    ]);
  });
});

describe("documentoDeVenta", () => {
  it("usa lo elegido al cobrar, si no la ficha; el reembolso hereda el de la venta original", () => {
    const fichas = new Map([
      ["c1", { id: "c1", tipoDocumento: "Factura" } as Cliente],
      ["c2", { id: "c2", tipoDocumento: "Boleta" } as Cliente],
    ]);
    const elegidaBoleta = venta("v1", "Lavado único", "2026-10-15T15:00:00Z", { clienteId: "c1", tipoDocumento: "Boleta" });
    const vieja = venta("v2", "Lavado único", "2026-10-15T15:00:00Z", { clienteId: "c1" });
    const invitado = venta("v3", "Lavado único", "2026-10-15T15:00:00Z");
    const facturaWeb = venta("wp-1", "Pack", "2026-10-15T15:00:00Z", { tipoDocumento: "Factura", rut: "76.123.456-7" });
    const reembolso = venta("reembolso-wp-1", TIPO_VENTA_REEMBOLSO, "2026-10-16T15:00:00Z");
    const ventas = [elegidaBoleta, vieja, invitado, facturaWeb, reembolso];
    const porId = new Map(ventas.map((v) => [v.id, v]));
    expect(ventas.map((v) => documentoDeVenta(v, porId, fichas))).toEqual(["Boleta", "Factura", "Boleta", "Factura", "Factura"]);
  });
});
