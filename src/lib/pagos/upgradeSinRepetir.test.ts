import { beforeEach, describe, expect, it, vi } from "vitest";
import { UPGRADE_PACK_KEY } from "@/lib/helpers";
import type { Venta } from "@/types";

// Lo que se fija acá: un pago web del upgrade no se le confirma a Transbank si
// el lavado ya lo tiene, y dos retornos simultáneos no pasan los dos.

let ficha: { id: string }[] = [];
let estado = "iniciada";
const sets: Record<string, unknown>[] = [];
const status = vi.fn();
vi.mock("@/lib/transbank", () => ({ webpayTransaction: () => ({ status: (t: string) => status(t) }) }));
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => {
        const join = { innerJoin: () => join, where: () => ({ limit: () => Promise.resolve(ficha) }) };
        return { ...join, where: () => ({ limit: () => Promise.resolve([{ estado, token: "tok" }]) }) };
      },
    }),
    update: () => ({ set: (v: Record<string, unknown>) => ({ where: () => (sets.push(v), Promise.resolve()) }) }),
  }),
}));

const base = { clienteId: "c1", patente: "AB1234", nombre: "X", plan: "", precio: 9990 };
const lavado = { ...base, id: "v1", tipo: "Lavado único", fecha: "2026-01-05T10:00:00.000Z" } as Venta;
const upgrade = { ...base, id: "v2", tipo: `${UPGRADE_PACK_KEY} (Web)`, fecha: "2026-01-05T11:00:00.000Z" } as Venta;

let ventas: Venta[] = [];
// Candado de verdad: cada uno espera a que termine el anterior y relee.
let cola: Promise<unknown> = Promise.resolve();
const candados: string[] = [];
vi.mock("@/lib/dataAccess/ventas", () => ({
  conCandadoUpgrade: (id: string, fn: (v: Venta[]) => Promise<unknown>) => {
    candados.push(id);
    const turno = cola.then(() => fn([...ventas]));
    cola = turno.catch(() => {});
    return turno;
  },
}));

import { conUpgradeSinRepetir, UPGRADE_REPETIDO } from "./upgradeSinRepetir";

describe("conUpgradeSinRepetir", () => {
  beforeEach(() => {
    ficha = [{ id: "c1" }];
    estado = "iniciada";
    ventas = [lavado];
    candados.length = 0;
    sets.length = 0;
    status.mockResolvedValue({ status: "INITIALIZED" });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("la orden no trae upgrade: confirma sin tomar el candado", async () => {
    ficha = [];
    expect(await conUpgradeSinRepetir("wp1", async () => "ok")).toBe("ok");
    expect(candados).toEqual([]);
  });

  it("el lavado todavía no tiene su upgrade: confirma", async () => {
    expect(await conUpgradeSinRepetir("wp1", async () => "ok")).toBe("ok");
    expect(candados).toEqual(["c1"]);
  });

  it("repetida pero ya cobrada, o Transbank no contesta: no la anula, queda para la conciliación", async () => {
    ventas = [lavado, upgrade];
    status.mockResolvedValue({ status: "AUTHORIZED", response_code: 0 });
    expect(await conUpgradeSinRepetir("wp1", async () => "ok")).toBe(UPGRADE_REPETIDO);
    status.mockRejectedValue(new Error("caído"));
    expect(await conUpgradeSinRepetir("wp1", async () => "ok")).toBe(UPGRADE_REPETIDO);
    expect(sets).toEqual([]);
  });

  it("ya lo tiene: no confirma y la orden queda anulada", async () => {
    ventas = [lavado, upgrade];
    const confirmar = vi.fn();
    expect(await conUpgradeSinRepetir("wp1", confirmar)).toBe(UPGRADE_REPETIDO);
    expect(confirmar).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith("tok");
    expect(sets).toEqual([expect.objectContaining({ estado: "anulada" })]);
  });

  it("dos pagos a la vez: se confirma uno solo", async () => {
    const confirmar = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      ventas = [lavado, upgrade];
      return "ok";
    });
    const r = await Promise.all([conUpgradeSinRepetir("wp1", confirmar), conUpgradeSinRepetir("wp2", confirmar)]);
    expect(r).toEqual(["ok", UPGRADE_REPETIDO]);
    expect(confirmar).toHaveBeenCalledTimes(1);
  });

  it("la venta es de esta misma orden (retorno repetido): no la trata como otra compra", async () => {
    ventas = [lavado, upgrade];
    estado = "aprobada";
    expect(await conUpgradeSinRepetir("wp1", async () => "ok")).toBe("ok");
  });
});
