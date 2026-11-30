import { describe, expect, it } from "vitest";
import { desgloseVenta, indexarCuponesPorCodigo } from "./desgloseVenta";

const cupones = indexarCuponesPorCodigo([
  { codigo: "Z2QWWB", tipo: "descuento" as const, valor: 3000, esPorcentaje: false, nombreLote: "ROGER MUÑOZ" },
  { codigo: "PCT20", tipo: "descuento" as const, valor: 20, esPorcentaje: true, nombreLote: "20%" },
  { codigo: "VALE1", tipo: "vale" as const, valor: 0, esPorcentaje: false, nombreLote: "Vale" },
]);

describe("desgloseVenta", () => {
  it("sin cupón: lista = total, sin descuento", () => {
    expect(desgloseVenta({ precio: 9990 }, cupones)).toMatchObject({ precioLista: 9990, descuento: 0, total: 9990, cuponSinMonto: false });
  });

  it("cupón de monto fijo: reconstruye la lista (caso LBLC48)", () => {
    expect(desgloseVenta({ precio: 6990, cuponCodigo: "z2qwwb" }, cupones)).toMatchObject({
      precioLista: 9990,
      descuento: 3000,
      total: 6990,
      cuponNombre: "ROGER MUÑOZ",
    });
  });

  it("cupón de porcentaje: despeja la lista", () => {
    expect(desgloseVenta({ precio: 7992, cuponCodigo: "PCT20" }, cupones)).toMatchObject({ precioLista: 9990, descuento: 1998, total: 7992 });
  });

  it("código desconocido o vale: no inventa monto", () => {
    expect(desgloseVenta({ precio: 6990, cuponCodigo: "NOEXISTE" }, cupones)).toMatchObject({ descuento: 0, cuponSinMonto: true });
    expect(desgloseVenta({ precio: 0, cuponCodigo: "VALE1" }, cupones)).toMatchObject({ descuento: 0, cuponSinMonto: true });
  });
});
