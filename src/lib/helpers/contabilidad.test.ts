import { describe, expect, it } from "vitest";
import { gastoSinIva } from "./contabilidad";

const egreso = (monto: number, tipoDocumento?: "Boleta" | "Factura", notas?: string) => ({ monto, tipoDocumento, notas });

describe("gastoSinIva", () => {
  it("una boleta, un sueldo o un gasto sin documento cuestan el total", () => {
    expect(gastoSinIva(egreso(11_900, "Boleta"))).toBe(11_900);
    expect(gastoSinIva(egreso(4_500_000))).toBe(4_500_000);
  });

  it("usa el IVA anotado por Facturas de compra, con su parte exenta", () => {
    expect(gastoSinIva(egreso(21_900, "Factura", "Desde Facturas de compra. Neto 10000, exento 10000, IVA 1900."))).toBe(20_000);
  });

  it("entiende el formato con puntos de Fabricación", () => {
    expect(
      gastoSinIva(egreso(1_190_000, "Factura", "Maquila $800.000 + materias primas de la fábrica $200.000 = neto $1.000.000 + IVA $190.000"))
    ).toBe(1_000_000);
  });

  it("una factura exenta no descuenta nada", () => {
    expect(gastoSinIva(egreso(50_000, "Factura", "Desde Facturas de compra. Neto 0, exento 50000, IVA 0."))).toBe(50_000);
  });

  it("una nota de crédito conserva el signo", () => {
    expect(gastoSinIva(egreso(-11_900, "Factura", "Desde Facturas de compra. Neto 10000, exento 0, IVA 1900."))).toBe(-10_000);
  });

  it("una factura anotada a mano, o con un IVA que no calza, se toma como afecta completa", () => {
    expect(gastoSinIva(egreso(11_900, "Factura"))).toBeCloseTo(10_000);
    expect(gastoSinIva(egreso(11_900, "Factura", "Neto + IVA 19%"))).toBeCloseTo(10_000);
    expect(gastoSinIva(egreso(11_900, "Factura", "Desde Facturas de compra. Neto 100000, exento 0, IVA 19000."))).toBeCloseTo(10_000);
  });
});
