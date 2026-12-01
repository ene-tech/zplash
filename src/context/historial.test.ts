import { describe, expect, it } from "vitest";
import { fundirPorId, historialClienteCubierto, historialCubre, patchHistorial } from "./historial";
import type { AppData, Ingreso, Venta } from "@/types";

// Lo que decide si una pantalla sale a la base o no, y cómo se funde lo que
// trae con lo que ya hay en memoria. Ver loadHistorial / asegurarHistorial:
// desde el 2026-12-01 el login trae solo los últimos 30 días.

describe("historialCubre", () => {
  it("con todo cargado (null) cubre cualquier rango, incluido 'todo'", () => {
    expect(historialCubre(null, "2024-01-01")).toBe(true);
    expect(historialCubre(null, null)).toBe(true);
  });

  it("sin nada cargado no cubre nada", () => {
    expect(historialCubre(undefined, "2026-11-01")).toBe(false);
    expect(historialCubre(undefined, null)).toBe(false);
  });

  it("una ventana parcial cubre lo que empieza igual o después", () => {
    expect(historialCubre("2026-11-01", "2026-11-01")).toBe(true);
    expect(historialCubre("2026-11-01", "2026-11-15")).toBe(true);
  });

  it("una ventana parcial NO cubre lo que empieza antes, ni 'todo'", () => {
    expect(historialCubre("2026-11-01", "2026-10-31")).toBe(false);
    expect(historialCubre("2026-11-01", null)).toBe(false);
  });
});

describe("historialClienteCubierto", () => {
  it("con el historial completo en memoria no hace falta pedir ninguna ficha", () => {
    expect(historialClienteCubierto(null, new Set(), "c1")).toBe(true);
  });

  it("con una ventana parcial solo está cubierto el cliente ya traído", () => {
    expect(historialClienteCubierto("2026-11-01", new Set(["c1"]), "c1")).toBe(true);
    expect(historialClienteCubierto("2026-11-01", new Set(["c1"]), "c2")).toBe(false);
  });
});

const venta = (id: string, fecha: string): Venta =>
  ({ id, fecha, clienteId: "c1", patente: "AB1234", nombre: "Ana", plan: "", precio: 9990, tipo: "Lavado único" }) as Venta;

describe("fundirPorId", () => {
  it("devuelve el MISMO arreglo si no llega nada nuevo (para no invalidar los useMemo)", () => {
    const actual = [venta("v2", "2026-11-20T10:00:00Z"), venta("v1", "2026-11-10T10:00:00Z")];
    expect(fundirPorId(actual, [], (v) => v.fecha)).toBe(actual);
    expect(fundirPorId(actual, [venta("v1", "2026-11-10T10:00:00Z")], (v) => v.fecha)).toBe(actual);
  });

  it("no pisa la fila que ya estaba en memoria", () => {
    const local = venta("v1", "2026-11-10T10:00:00Z");
    const delServidor = { ...local, precio: 1 };
    const fundido = fundirPorId([local], [delServidor, venta("v0", "2026-01-01T10:00:00Z")], (v) => v.fecha);
    expect(fundido.find((v) => v.id === "v1")).toBe(local);
  });

  it("agrega las nuevas y deja todo ordenado de la más reciente a la más vieja", () => {
    const actual = [venta("v3", "2026-11-20T10:00:00Z")];
    const nuevos = [venta("v1", "2026-01-05T10:00:00Z"), venta("v2", "2026-06-05T10:00:00Z")];
    expect(fundirPorId(actual, nuevos, (v) => v.fecha).map((v) => v.id)).toEqual(["v3", "v2", "v1"]);
  });
});

describe("patchHistorial", () => {
  const base = {
    ventas: [venta("v2", "2026-11-20T10:00:00Z")],
    ingresos: [{ id: "i2", fecha: "2026-11-20T10:00:00Z", clienteId: "c1" } as Ingreso],
    movimientosContables: [],
    cupones: [],
  } as unknown as AppData;

  it("solo toca las tablas que llegaron", () => {
    const patch = patchHistorial(base, { ventas: [venta("v1", "2026-02-01T10:00:00Z")] });
    expect(Object.keys(patch)).toEqual(["ventas"]);
    expect(patch.ventas!.map((v) => v.id)).toEqual(["v2", "v1"]);
  });

  it("funde cupones por creadoEn, que es su fecha", () => {
    const patch = patchHistorial(base, {
      cupones: [
        { id: "k1", codigo: "AAA111", creadoEn: "2026-01-01T10:00:00Z" },
        { id: "k2", codigo: "BBB222", creadoEn: "2026-05-01T10:00:00Z" },
      ] as AppData["cupones"],
    });
    expect(patch.cupones!.map((c) => c.id)).toEqual(["k2", "k1"]);
  });
});
