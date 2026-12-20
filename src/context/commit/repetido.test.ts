import { describe, expect, it } from "vitest";
import type { AppData, Ingreso, Venta } from "@/types";
import { gemelosDe, idsNuevos } from "./repetido";

const en = (seg: number) => new Date(Date.parse("2026-12-19T15:00:00Z") + seg * 1000).toISOString();
const ingreso = (id: string, seg: number, extra: Partial<Ingreso> = {}) => ({ id, patente: "ABCD12", fecha: en(seg), ...extra }) as Ingreso;
const venta = (id: string, seg: number, extra: Partial<Venta> = {}) =>
  ({ id, patente: "ABCD12", fecha: en(seg), tipo: "Lavado único", precio: 9990, ...extra }) as Venta;
const data = (ingresos: Ingreso[], ventas: Venta[] = []) => ({ ingresos, ventas }) as AppData;

describe("gemelosDe", () => {
  it("el segundo toque del mismo ingreso, aunque traiga otro ticket o la copia vieja de la lista", () => {
    const previo = data([ingreso("i1", 0, { cuponCodigo: "AAA" })]);
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 3, { cuponCodigo: "BBB" })] })).toEqual(["i1"]);
  });
  it("una pasada más tarde, de otro auto o sin patente no es repetida", () => {
    const previo = data([ingreso("i1", 0), ingreso("i0", 0, { patente: "" })]);
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 25), ...previo.ingresos] })).toBeNull();
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 2, { patente: "ZZZZ99" }), ...previo.ingresos] })).toBeNull();
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 2, { patente: "" }), ...previo.ingresos] })).toBeNull();
  });
  it("cobrar el lavado de una pasada recién marcada sí se guarda", () => {
    const previo = data([ingreso("i1", 0)]);
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 5), ...previo.ingresos], ventas: [venta("v1", 5)] })).toBeNull();
  });
  it("canjear el lavado web o la garantía tras una pasada normal sí se guarda", () => {
    const previo = data([ingreso("i1", 0)]);
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 5, { glosa: "Lavado web" }), ...previo.ingresos] })).toBeNull();
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 5, { esGarantia: true }), ...previo.ingresos] })).toBeNull();
    expect(gemelosDe(previo, { ingresos: [ingreso("i2", 5, { viaCupon: true }), ...previo.ingresos] })).toBeNull();
  });
  it("idsNuevos: solo lo agregado", () => {
    const previo = data([ingreso("i1", 0)], [venta("v1", 0)]);
    expect(idsNuevos(previo, { ingresos: [ingreso("i2", 90), ...previo.ingresos], ventas: [venta("v1", 0, { precio: 1 })] })).toEqual(["i2"]);
  });
  it("la misma venta dos veces es repetida; otro precio o servicio no", () => {
    const previo = data([], [venta("v1", 0)]);
    expect(gemelosDe(previo, { ventas: [venta("v2", 10), ...previo.ventas] })).toEqual(["v1"]);
    expect(gemelosDe(previo, { ventas: [venta("v2", 10, { precio: 5000 }), ...previo.ventas] })).toBeNull();
    expect(gemelosDe(previo, { ventas: [venta("v2", 10, { tipo: "Chasis" }), ...previo.ventas] })).toBeNull();
  });
  it("editar o borrar no es repetir", () => {
    const previo = data([ingreso("i1", 0)], [venta("v1", 0)]);
    expect(gemelosDe(previo, { ingresos: [], ventas: [venta("v1", 0, { precio: 1 })] })).toBeNull();
  });
});
