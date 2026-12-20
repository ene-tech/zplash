import { beforeEach, describe, expect, it, vi } from "vitest";

// Estas Server Actions son endpoints POST invocables desde afuera y su id
// viaja en el bundle público (AppContext las importa desde un componente
// "use client"). Hasta este cambio no chequeaban sesión: un POST sin cookie
// devolvía `clientes` entero —nombre, correo, teléfono, RUT, dirección de
// todos—, la cartola bancaria, la contabilidad y los contratos del personal.
// Lo que se fija acá es esa puerta.

const mockSesion = vi.fn();
vi.mock("@/lib/session", () => ({
  sesionActual: () => mockSesion(),
  tieneAlgunModulo: async (requeridos: string[]) => requeridos.some((m) => mockSesion()?.modulos.includes(m)),
}));
const GERENCIA = { id: "g", nombre: "Gerencia", modulos: ["contabilidad", "stats", "perfiles"] };
const MESON = { id: "m", nombre: "Ana", modulos: ["operador", "servicios", "pos"] };

const mockLoadCore = vi.fn();
const mockLoadHistorial = vi.fn();
const mockLoadVencidos = vi.fn();
const mockLoadPerfilesLogin = vi.fn();
vi.mock("@/lib/dataAccess", () => ({
  loadCore: () => mockLoadCore(),
  loadHistorial: (conMovimientos: boolean) => mockLoadHistorial(conMovimientos),
  loadDescuentosVencidos: () => mockLoadVencidos(),
  loadPerfilesLogin: () => mockLoadPerfilesLogin(),
}));

import { loadCore, loadDescuentosVencidos, loadHistorial, loadPerfilesLogin } from "./loadAll";

describe("gate de sesión de las Server Actions de carga", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadCore.mockResolvedValue({ clientes: [{ id: "c1", email: "ana@ejemplo.com" }] });
    mockLoadHistorial.mockResolvedValue({ ventas: [], ingresos: [], movimientosContables: [] });
    mockLoadVencidos.mockResolvedValue([]);
    mockLoadPerfilesLogin.mockResolvedValue([{ id: "p1", nombre: "Gerencia", modulos: [] }]);
  });

  for (const [nombre, accion] of [
    ["loadCore", loadCore],
    ["loadHistorial", loadHistorial],
  ] as const) {
    it(`${nombre} no devuelve nada sin sesión`, async () => {
      mockSesion.mockReturnValue(null);
      await expect(accion()).rejects.toThrow("Sin sesión");
    });

    it(`${nombre} sí consulta la base con sesión válida`, async () => {
      mockSesion.mockReturnValue(GERENCIA);
      await expect(accion()).resolves.toBeDefined();
    });
  }

  it("loadPerfilesLogin sigue siendo público: la pantalla de login lo necesita antes de haber iniciado sesión", async () => {
    mockSesion.mockReturnValue(null);
    const perfiles = await loadPerfilesLogin();
    expect(perfiles).toEqual([{ id: "p1", nombre: "Gerencia", modulos: [] }]);
    expect(mockSesion).not.toHaveBeenCalled();
  });

  it("el mesón no recibe la contabilidad ni la cartola del banco; Gerencia sí", async () => {
    mockLoadCore.mockResolvedValue({ clientes: [{ id: "c1" }], cartolaMovimientos: [{ id: "b1" }] });
    mockSesion.mockReturnValue(MESON);
    expect((await loadCore()).cartolaMovimientos).toEqual([]);
    await loadHistorial();
    expect(mockLoadHistorial).toHaveBeenLastCalledWith(false);

    mockSesion.mockReturnValue(GERENCIA);
    expect((await loadCore()).cartolaMovimientos).toHaveLength(1);
    await loadHistorial();
    expect(mockLoadHistorial).toHaveBeenLastCalledWith(true);
  });

  it("los descuentos vencidos solo los pide quien tiene esas pantallas", async () => {
    mockSesion.mockReturnValue(MESON);
    await expect(loadDescuentosVencidos()).rejects.toThrow("Sin acceso");
    mockSesion.mockReturnValue(GERENCIA);
    await expect(loadDescuentosVencidos()).resolves.toEqual([]);
  });
});
