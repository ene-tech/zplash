import { beforeEach, describe, expect, it, vi } from "vitest";
import { UPGRADE_DESCUENTO_KEY, UPGRADE_PACK_KEY } from "@/lib/helpers";
import type { Venta } from "@/types";

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/atribucion/ctwaGuardar", () => ({ atribuirVentasCtwa: vi.fn() }));
vi.mock("@/lib/facturacion", () => ({ emitirFacturasAutomaticas: vi.fn() }));
vi.mock("@/lib/mailing/reglas", () => ({ evaluarReglasCorreoPorVenta: vi.fn() }));
vi.mock("@/lib/whatsapp/reglas", () => ({ evaluarReglasPorVenta: vi.fn() }));

let enLaBase: Venta[] = [];
const orden: string[] = [];
vi.mock("@/db", () => ({
  getDb: () => ({
    transaction: (cb: (tx: unknown) => unknown) =>
      cb({
        execute: () => (orden.push("candado"), Promise.resolve()),
        select: () => ({ from: () => ({ where: () => (orden.push("ventas"), Promise.resolve(enLaBase)) }) }),
      }),
  }),
}));

import { duplicaUpgradeLavado } from "./ventas";

const venta = (id: string, tipo: string, hora: string) =>
  ({ id, clienteId: "c1", patente: "AB1234", nombre: "X", plan: "", precio: 9990, tipo, fecha: `2026-01-05T${hora}:00.000Z` }) as Venta;
const lavado = venta("v1", "Lavado único", "10:00");
const delMeson = venta("v9", UPGRADE_PACK_KEY, "12:00");

describe("duplicaUpgradeLavado", () => {
  beforeEach(() => {
    orden.length = 0;
  });

  it("el cliente ya lo compró en la web y el mesón no se había enterado: es repetida", async () => {
    enLaBase = [lavado, venta("v2", `${UPGRADE_PACK_KEY} (Web)`, "11:00")];
    expect(await duplicaUpgradeLavado([delMeson])).toBe(true);
    expect(orden).toEqual(["candado", "ventas"]);
  });

  it("vale también para el del lavado con descuento", async () => {
    enLaBase = [lavado, venta("v2", `${UPGRADE_DESCUENTO_KEY} (Web)`, "11:00")];
    expect(await duplicaUpgradeLavado([venta("v9", UPGRADE_DESCUENTO_KEY, "12:00")])).toBe(true);
  });

  it("primera compra, o editar una que ya está guardada: pasa", async () => {
    enLaBase = [lavado];
    expect(await duplicaUpgradeLavado([delMeson])).toBe(false);
    enLaBase = [lavado, delMeson, venta("v2", `${UPGRADE_PACK_KEY} (Web)`, "11:00")];
    expect(await duplicaUpgradeLavado([delMeson])).toBe(false);
  });

  it("otras ventas no consultan nada", async () => {
    expect(await duplicaUpgradeLavado([lavado])).toBe(false);
    expect(orden).toEqual([]);
  });
});
