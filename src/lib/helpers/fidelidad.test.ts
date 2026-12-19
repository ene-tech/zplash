import { describe, expect, it } from "vitest";
import { cierresFidelidad, tarjetaFidelidad } from "./fidelidad";

const lavados = (n: number, extra: { esGarantia?: boolean; citaId?: string } = {}) => Array.from({ length: n }, () => ({ fecha: "2026-12-20T15:00:00Z", ...extra }));

describe("tarjetaFidelidad", () => {
  it("un sello por lavado", () => {
    expect(tarjetaFidelidad([])).toEqual({ sellos: 0, completas: 0 });
    expect(tarjetaFidelidad(lavados(7))).toEqual({ sellos: 7, completas: 0 });
  });

  it("queda llena en 12 y el 13 abre otra", () => {
    expect(tarjetaFidelidad(lavados(12))).toEqual({ sellos: 12, completas: 1 });
    expect(tarjetaFidelidad(lavados(13))).toEqual({ sellos: 1, completas: 1 });
    expect(tarjetaFidelidad(lavados(24))).toEqual({ sellos: 12, completas: 2 });
  });

  it("la garantía no suma", () => {
    expect(tarjetaFidelidad([...lavados(2), ...lavados(1, { esGarantia: true })]).sellos).toBe(2);
  });

  it("una cita de servicio adicional no suma", () => {
    expect(tarjetaFidelidad([...lavados(2), ...lavados(1, { citaId: "c1" })]).sellos).toBe(2);
  });

  it("parte el 19-dic-2026 en hora de Chile", () => {
    // 23:30 del 18 en Chile ya es 19 en UTC: no entra.
    expect(tarjetaFidelidad([{ fecha: "2026-12-19T02:30:00Z" }]).sellos).toBe(0);
    expect(tarjetaFidelidad([{ fecha: "2026-12-19T12:00:00Z" }]).sellos).toBe(1);
  });
});

describe("cierresFidelidad", () => {
  const conId = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, fecha: new Date(Date.UTC(2026, 11, 20, 15, i)).toISOString() }));

  it("el lavado 12 y el 24, por fecha y no por el orden en que vengan", () => {
    expect(cierresFidelidad(conId(11))).toEqual([]);
    expect(cierresFidelidad(conId(25).reverse())).toEqual(["i12", "i24"]);
  });

  it("lo que no da sello no corre la cuenta", () => {
    const garantia = { id: "g", fecha: "2026-12-20T14:00:00Z", esGarantia: true };
    expect(cierresFidelidad([garantia, ...conId(12)])).toEqual(["i12"]);
  });
});
