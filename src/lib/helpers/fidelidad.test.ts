import { describe, expect, it } from "vitest";
import { cierresFidelidad, tarjetaFidelidad } from "./fidelidad";

const lavados = (n: number, extra: { esGarantia?: boolean; citaId?: string } = {}) => Array.from({ length: n }, () => ({ fecha: "2026-12-20T15:00:00Z", ...extra }));

describe("tarjetaFidelidad", () => {
  it("la primera parte con 2 sellos y suma uno por lavado", () => {
    expect(tarjetaFidelidad([])).toEqual({ sellos: 2, completas: 0 });
    expect(tarjetaFidelidad(lavados(7))).toEqual({ sellos: 9, completas: 0 });
  });

  it("queda llena con el lavado 8 y el 9 abre otra, que ya parte de cero", () => {
    expect(tarjetaFidelidad(lavados(8))).toEqual({ sellos: 10, completas: 1 });
    expect(tarjetaFidelidad(lavados(9))).toEqual({ sellos: 1, completas: 1 });
    expect(tarjetaFidelidad(lavados(18))).toEqual({ sellos: 10, completas: 2 });
  });

  it("la garantía no suma", () => {
    expect(tarjetaFidelidad([...lavados(2), ...lavados(1, { esGarantia: true })]).sellos).toBe(4);
  });

  it("una cita de servicio adicional no suma", () => {
    expect(tarjetaFidelidad([...lavados(2), ...lavados(1, { citaId: "c1" })]).sellos).toBe(4);
  });

  it("parte el 19-dic-2026 en hora de Chile", () => {
    // 23:30 del 18 en Chile ya es 19 en UTC: no da sello, y lo deja de antiguo.
    expect(tarjetaFidelidad([{ fecha: "2026-12-19T02:30:00Z" }]).sellos).toBe(0);
    expect(tarjetaFidelidad([{ fecha: "2026-12-19T12:00:00Z" }]).sellos).toBe(3);
  });

  it("el cliente antiguo (pasó antes del 19-dic-2026) parte en 0 y llena con el lavado 10", () => {
    const antes = { fecha: "2026-11-02T15:00:00Z" };
    expect(tarjetaFidelidad([antes])).toEqual({ sellos: 0, completas: 0 });
    expect(tarjetaFidelidad([antes, ...lavados(9)])).toEqual({ sellos: 9, completas: 0 });
    expect(tarjetaFidelidad([antes, ...lavados(10)])).toEqual({ sellos: 10, completas: 1 });
  });

  it("una garantía o una cita de antes no lo hacen antiguo", () => {
    expect(tarjetaFidelidad([{ fecha: "2026-11-02T15:00:00Z", esGarantia: true }]).sellos).toBe(2);
    expect(tarjetaFidelidad([{ fecha: "2026-11-02T15:00:00Z", citaId: "c1" }]).sellos).toBe(2);
  });
});

describe("cierresFidelidad", () => {
  const conId = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, fecha: new Date(Date.UTC(2026, 11, 20, 15, i)).toISOString() }));

  it("el lavado 8 y el 18, por fecha y no por el orden en que vengan", () => {
    expect(cierresFidelidad(conId(7))).toEqual([]);
    expect(cierresFidelidad(conId(19).reverse())).toEqual(["i8", "i18"]);
  });

  it("lo que no da sello no corre la cuenta", () => {
    const garantia = { id: "g", fecha: "2026-12-20T14:00:00Z", esGarantia: true };
    expect(cierresFidelidad([garantia, ...conId(8)])).toEqual(["i8"]);
  });

  it("el del cliente antiguo es el lavado 10 y el 20", () => {
    const antes = { id: "viejo", fecha: "2026-11-02T15:00:00Z" };
    expect(cierresFidelidad([antes, ...conId(20)])).toEqual(["i10", "i20"]);
  });
});
