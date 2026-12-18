import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cliente, DisparoReglaWhatsapp, ReglaWhatsapp, Venta } from "@/types";

// condicionSoloSiUpgradeDisponible (ver @/db/schema/whatsapp): el mensaje con
// espera que ofrece el upgrade del lavado único no sale si, llegada la hora, esa
// venta ya no lo da — el cliente contrató un plan, se le pasó la ventana o ya lo
// compró. Lo que se fija acá es que el filtro corra en
// procesarDisparosProgramados y también con accion="mensaje_simple", que es
// justo la forma de las reglas que solo cuentan la oferta.

const h = vi.hoisted(() => ({
  regla: null as ReglaWhatsapp | null,
  cliente: null as Cliente | null,
  disparos: [] as DisparoReglaWhatsapp[],
  ventas: [] as Venta[],
  horasVentana: 24,
  marcados: [] as { id: string; estado: string }[],
  ejecutar: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => {
  // Las dos consultas de procesarDisparosProgramados sobre `ventas`: la de
  // origen por id (termina en .limit, devuelve una) y todas las del cliente
  // (se awaitea el where, por eso la cadena es thenable).
  const cadena = () => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "from", "where"]) c[m] = () => c;
    c.limit = async () => h.ventas.slice(0, 1);
    c.then = (resolver: (v: Venta[]) => unknown) => Promise.resolve(h.ventas).then(resolver);
    return c;
  };
  return { getDb: () => cadena() };
});
vi.mock("@/lib/dataAccess/whatsapp", () => ({
  listarDisparosProgramadosVencidos: async () => h.disparos,
  tomarDisparoProgramado: async () => true,
  obtenerReglaWhatsapp: async () => h.regla,
  marcarDisparoReglaWhatsapp: async (id: string, cambios: { estado: string }) => void h.marcados.push({ id, estado: cambios.estado }),
  listarReglasWhatsappActivas: async () => [],
  registrarDisparoReglaWhatsapp: async () => null,
  reactivarDisparoOmitido: async () => null,
}));
vi.mock("@/lib/dataAccess/clientes", () => ({ clienteFromRow: (r: unknown) => r }));
vi.mock("@/lib/dataAccess/config", () => ({ getConfig: async () => ({ horasVentanaUpgradePlan: h.horasVentana }) }));
vi.mock("@/lib/dataAccess/ventas", () => ({ ventaFromRow: (r: unknown) => r }));
vi.mock("@/lib/mailing/reglas/cron", () => ({ patentesConAutopago: async () => new Set<string>() }));
vi.mock("./motor", () => ({
  MS_POR_DIA: 86_400_000,
  LOTE_CUPON_SIN_VISITA: "Vuelve - sin visitas",
  buscarCliente: async () => h.cliente,
  ejecutarAccionRegla: h.ejecutar,
  promoVipParaCliente: vi.fn(),
}));

import { procesarDisparosProgramados } from "./cron";

const LAVADO: Venta = {
  id: "v1",
  clienteId: "c1",
  patente: "AB1234",
  nombre: "Juan",
  plan: "",
  precio: 9990,
  tipo: "Lavado único",
  fecha: new Date(Date.now() - 2 * 3600_000).toISOString(),
};

const regla = (extra: Partial<ReglaWhatsapp> = {}): ReglaWhatsapp =>
  ({
    id: "r1",
    nombre: "Ofrece el upgrade",
    activa: true,
    tipoEvento: "venta_creada",
    accion: "mensaje_simple",
    condicionSoloSiUpgradeDisponible: true,
    ...extra,
  }) as ReglaWhatsapp;

describe("procesarDisparosProgramados con condicionSoloSiUpgradeDisponible", () => {
  beforeEach(() => {
    h.regla = regla();
    h.cliente = { id: "c1", nombre: "Juan", patente: "AB1234", creadoEn: "2026-01-01T00:00:00.000Z" };
    h.disparos = [{ id: "d1", reglaId: "r1", origenTipo: "venta", origenId: "v1", clienteId: "c1", estado: "programado", enviarEn: "", creadoEn: "" }];
    h.ventas = [LAVADO];
    h.horasVentana = 24;
    h.marcados = [];
    h.ejecutar.mockReset().mockResolvedValue(undefined);
  });

  it("manda el mensaje y le pasa la venta de origen (para {{lavadosUpgrade}})", async () => {
    expect(await procesarDisparosProgramados()).toEqual({ procesados: 1, errores: 0 });
    expect(h.ejecutar).toHaveBeenCalledTimes(1);
    expect(h.ejecutar.mock.calls[0][8]).toEqual(LAVADO);
  });

  it("no lo manda si el cliente ya tiene plan vigente", async () => {
    h.cliente = { ...h.cliente!, vencimiento: new Date(Date.now() + 20 * 86_400_000).toISOString() };
    expect(await procesarDisparosProgramados()).toEqual({ procesados: 0, errores: 0 });
    expect(h.ejecutar).not.toHaveBeenCalled();
    expect(h.marcados).toEqual([{ id: "d1", estado: "omitido" }]);
  });

  it("no lo manda si la ventana del upgrade ya se cerró", async () => {
    h.horasVentana = 1;
    expect(await procesarDisparosProgramados()).toEqual({ procesados: 0, errores: 0 });
    expect(h.ejecutar).not.toHaveBeenCalled();
    expect(h.marcados).toEqual([{ id: "d1", estado: "omitido" }]);
  });

  it("no lo manda si ya compró el upgrade", async () => {
    h.ventas = [LAVADO, { ...LAVADO, id: "v2", tipo: "Upgrade a Promo 4 Lavados (Web)", fecha: new Date().toISOString() }];
    expect(await procesarDisparosProgramados()).toEqual({ procesados: 0, errores: 0 });
    expect(h.ejecutar).not.toHaveBeenCalled();
    expect(h.marcados).toEqual([{ id: "d1", estado: "omitido" }]);
  });

  it("sin la condición prendida sale igual, como hasta ahora", async () => {
    h.regla = regla({ condicionSoloSiUpgradeDisponible: undefined });
    h.horasVentana = 1;
    expect(await procesarDisparosProgramados()).toEqual({ procesados: 1, errores: 0 });
    expect(h.ejecutar).toHaveBeenCalledTimes(1);
  });
});
