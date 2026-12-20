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
  precios: [] as { plan: string; normal: number; promo: number }[],
  horasVentana: 24,
  marcados: [] as { id: string; estado: string }[],
  ejecutar: vi.fn(),
}));

vi.mock("server-only", () => ({}));
// Los precios se awaitean en el from(). Sobre `ventas` hay dos consultas: la de
// origen por id (termina en .limit, devuelve una) y todas las del cliente (se
// awaitea el where).
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () =>
        Object.assign(Promise.resolve(h.precios), {
          where: () => Object.assign(Promise.resolve(h.ventas), { limit: async () => h.ventas.slice(0, 1) }),
        }),
    }),
  }),
}));
vi.mock("@/lib/push/fcm", () => ({ fcmConfigurado: () => false }));
vi.mock("@/lib/dataAccess/whatsapp", () => ({
  listarDisparosProgramadosVencidos: async () => h.disparos,
  tomarDisparoProgramado: async () => true,
  obtenerReglaWhatsapp: async () => h.regla,
  marcarDisparoReglaWhatsapp: async (id: string, cambios: { estado: string }) => void h.marcados.push({ id, estado: cambios.estado }),
  listarReglasWhatsappActivas: async () => (h.regla ? [h.regla] : []),
  registrarDisparoReglaWhatsapp: async () => ({ id: "d1" }),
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
import { evaluarReglasPorVenta } from "./disparadores";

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

beforeEach(() => {
  h.regla = regla();
  h.precios = [];
  h.cliente = { id: "c1", nombre: "Juan", patente: "AB1234", creadoEn: "2026-01-01T00:00:00.000Z" };
  h.disparos = [{ id: "d1", reglaId: "r1", origenTipo: "venta", origenId: "v1", clienteId: "c1", estado: "programado", enviarEn: "", creadoEn: "" }];
  h.ventas = [LAVADO];
  h.horasVentana = 24;
  h.marcados = [];
  h.ejecutar.mockReset().mockResolvedValue(undefined);
});

describe("procesarDisparosProgramados con condicionSoloSiUpgradeDisponible", () => {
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

  it("no lo manda si el upgrade está apagado con precio $0", async () => {
    h.precios = [{ plan: "Upgrade a Promo 4 Lavados", normal: 0, promo: 0 }];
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

// La regla sin espera sale al registrar la venta, sin pasar por el cron: el
// filtro tiene que correr ahí también.
describe("evaluarReglasPorVenta (sin espera) con condicionSoloSiUpgradeDisponible", () => {
  it("manda el mensaje si la venta da el upgrade", async () => {
    await evaluarReglasPorVenta([LAVADO]);
    expect(h.ejecutar).toHaveBeenCalledTimes(1);
  });

  it("no lo manda si la venta no lo da", async () => {
    const web = { ...LAVADO, tipo: "Promo 2 Lavados (Web)" };
    h.ventas = [web];
    await evaluarReglasPorVenta([web]);
    expect(h.ejecutar).not.toHaveBeenCalled();
    expect(h.marcados).toEqual([{ id: "d1", estado: "omitido" }]);
  });

  it("sin la condición prendida sale igual", async () => {
    h.regla = regla({ condicionSoloSiUpgradeDisponible: undefined });
    const web = { ...LAVADO, tipo: "Promo 2 Lavados (Web)" };
    h.ventas = [web];
    await evaluarReglasPorVenta([web]);
    expect(h.ejecutar).toHaveBeenCalledTimes(1);
  });
});
