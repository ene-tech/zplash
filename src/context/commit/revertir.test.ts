import { describe, expect, it } from "vitest";
import { revertirPatch } from "./revertir";

type Fila = { id: string; v: number };
type Datos = { ventas: Fila[]; clientes: Fila[]; config: { a: number } };

const a = { id: "a", v: 1 };
const b = { id: "b", v: 1 };
const base: Datos = { ventas: [a, b], clientes: [a], config: { a: 1 } };

describe("revertirPatch", () => {
  it("sin nada en medio, deja todo como antes del commit", () => {
    const patch = { ventas: [{ id: "n", v: 9 }, a, b], config: { a: 2 } };
    expect(revertirPatch({ ...base, ...patch }, base, patch)).toEqual(base);
  });

  it("no borra el historial que llegó mientras se guardaba", () => {
    const vacio: Datos = { ...base, ventas: [] };
    const patch = { ventas: [{ id: "n", v: 9 }] };
    const actual: Datos = { ...vacio, ventas: [a, b] };
    expect(revertirPatch(actual, vacio, patch).ventas).toEqual([a, b]);
  });

  it("conserva lo que guardó otro commit y saca solo la fila que falló", () => {
    const nueva = { id: "n", v: 9 };
    const ajena = { id: "x", v: 5 };
    const patch = { ventas: [nueva, a, b] };
    const actual: Datos = { ...base, ventas: [ajena, nueva, a, b], clientes: [ajena] };
    const r = revertirPatch(actual, base, patch);
    expect(r.ventas).toEqual([ajena, a, b]);
    expect(r.clientes).toEqual([ajena]);
  });

  it("devuelve la versión anterior de una fila editada aunque la lista haya cambiado", () => {
    const patch = { clientes: [{ id: "a", v: 99 }] };
    // recalcularVisitasClientes arma objetos nuevos: la fila ya no es la misma referencia.
    const actual: Datos = { ...base, clientes: [{ id: "a", v: 99 }, b] };
    expect(revertirPatch(actual, base, patch).clientes).toEqual([a, b]);
  });

  it("repone la fila cuyo borrado no se guardó", () => {
    const patch = { ventas: [b] };
    const actual: Datos = { ...base, ventas: [{ id: "x", v: 5 }, b] };
    expect(revertirPatch(actual, base, patch).ventas).toEqual([a, { id: "x", v: 5 }, b]);
  });
});
