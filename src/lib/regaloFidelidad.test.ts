import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ getDb: () => ({}) }));

import { regalosPorEmitir } from "./regaloFidelidad";

// Un lavado por minuto, "i1" el más antiguo.
const lavados = (n: number, desde = 1) =>
  Array.from({ length: n }, (_, i) => ({ id: `i${desde + i}`, fecha: new Date(Date.UTC(2026, 11, 20, 15, desde + i)).toISOString() }));

describe("regalosPorEmitir", () => {
  const ahora = new Date("2026-12-20T15:00:00Z");
  const ids = (l: ReturnType<typeof lavados>, emitidos: string[] = []) => regalosPorEmitir("ana@correo.cl", l, emitidos, ahora).map((r) => r.id);

  it("un ticket abierto por tarjeta completa, válido 30 días", () => {
    expect(ids(lavados(7))).toEqual([]);
    const [r, ...resto] = regalosPorEmitir("ana@correo.cl", lavados(8), [], ahora);
    expect(resto).toEqual([]);
    expect(r).toMatchObject({ id: "fidelidad-i8", tipo: "vale", email: "ana@correo.cl", nombreLote: "Tarjeta de fidelidad" });
    expect(r.patentesAutorizadas).toBeUndefined();
    // 23:59:59 del 19 de enero en Chile.
    expect(new Date(r.fechaCaducidad).toISOString().slice(0, 16)).toBe("2027-01-20T02:59");
  });

  it("no repite los que ya emitió", () => {
    expect(ids(lavados(17), ["fidelidad-i8"])).toEqual([]);
    expect(ids(lavados(18), ["fidelidad-i8"])).toEqual(["fidelidad-i18"]);
    expect(ids(lavados(18))).toEqual(["fidelidad-i8", "fidelidad-i18"]);
  });

  it("borrar un ingreso ya premiado no regala otro", () => {
    const sinUno = [...lavados(8).filter((l) => l.id !== "i5"), ...lavados(1, 9)];
    expect(ids(sinUno, ["fidelidad-i8"])).toEqual([]);
    expect(ids([...sinUno, ...lavados(10, 10)], ["fidelidad-i8"])).toEqual(["fidelidad-i19"]);
  });
});
