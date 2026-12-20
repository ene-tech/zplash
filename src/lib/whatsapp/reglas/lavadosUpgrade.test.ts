import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cliente, PlantillaWhatsapp, ReglaWhatsapp, Venta } from "@/types";

// {{lavadosUpgrade}} (ver variablesCalculadas en ./motor): cuántos lavados suma
// el upgrade de la venta que disparó la regla. Lo que se fija acá es que el
// reemplazo llegue de verdad al texto que sale —al SMS, y al ASUNTO y al CUERPO
// del correo— con el mismo número que cobra el mesón: 3 con la Promo 4 (lavado
// sin cupón) y 2 con la Promo 2 (lavado con descuento). Sin esto, un texto que
// prometa "suma {{lavadosUpgrade}} lavados" se manda con el placeholder crudo o
// con el número equivocado y el cliente llega al mesón a cobrar otra cosa.

const h = vi.hoisted(() => ({
  plantilla: null as PlantillaWhatsapp | null,
  ventas: [] as Venta[],
  precios: [] as { plan: string; normal: number; promo: number }[],
  sms: [] as { telefono: string; texto: string }[],
  marcados: [] as { id: string; estado: string }[],
  correos: [] as { to: string; subject: string; html: string }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({
  // lavadosUpgradeVigente awaitea el where() con las ventas del cliente y el
  // from() a secas con los precios.
  getDb: () => ({
    select: () => ({ from: () => Object.assign(Promise.resolve(h.precios), { where: async () => h.ventas }) }),
  }),
}));
vi.mock("@/lib/dataAccess/whatsapp", () => ({
  obtenerPlantillaWhatsapp: async () => h.plantilla,
  marcarDisparoReglaWhatsapp: async (id: string, cambios: { estado: string }) => void h.marcados.push({ id, estado: cambios.estado }),
}));
vi.mock("@/lib/dataAccess/clientes", () => ({ clienteFromRow: (r: unknown) => r, limpiarEmailCliente: async () => true }));
vi.mock("@/lib/dataAccess/cupones", () => ({ cuponFromRow: (r: unknown) => r, cuponToRow: (r: unknown) => r, upsertCupones: async () => true }));
vi.mock("@/lib/dataAccess/config", () => ({ getConfig: async () => ({ horasVentanaUpgradePlan: 24 }) }));
vi.mock("@/lib/dataAccess/ventas", () => ({ ventaFromRow: (r: unknown) => r }));
vi.mock("@/lib/push/enviar", () => ({ enviarPush: async () => false }));
vi.mock("@/lib/whatsapp/enviar", () => ({ enviarMensajePlantilla: async () => ({ id: "m1", estado: "enviado" }) }));
vi.mock("@/lib/sms/enviar", () => ({
  // Solo telefono y texto: enviarSms recibe además campana/clienteId/enviadoPor,
  // que acá no se están fijando.
  enviarSms: async (o: { telefono: string; texto: string }) => {
    h.sms.push({ telefono: o.telefono, texto: o.texto });
    return { ok: true };
  },
}));
vi.mock("@/lib/mailing/proveedor", () => ({
  enviarCorreoTransaccional: async (o: { to: string; subject: string; html: string }) => {
    h.correos.push({ to: o.to, subject: o.subject, html: o.html });
    return { ok: true };
  },
}));

import { ejecutarAccionRegla } from "./motor";

const CLIENTE = {
  id: "c1",
  nombre: "Juan",
  patente: "AB1234",
  telefono: "+56912345678",
  email: "juan@ejemplo.cl",
  creadoEn: "2026-01-01T00:00:00.000Z",
} as Cliente;

// Hace 2 horas: dentro de la ventana de 24 h de la config mockeada.
const lavado = (extra: Partial<Venta> = {}): Venta => ({
  id: "v1",
  clienteId: "c1",
  patente: "AB1234",
  nombre: "Juan",
  plan: "",
  precio: 9990,
  tipo: "Lavado único",
  fecha: new Date(Date.now() - 2 * 3600_000).toISOString(),
  ...extra,
});

const regla = (canal: "sms" | "correo"): ReglaWhatsapp =>
  ({ id: "r1", nombre: "Ofrece el upgrade", canal, accion: "mensaje_simple", tipoEvento: "venta_creada", plantillaWhatsappId: "p1" }) as ReglaWhatsapp;

beforeEach(() => {
  h.sms.length = 0;
  h.marcados.length = 0;
  h.correos.length = 0;
  h.ventas = [];
  h.precios = [];
  h.plantilla = null;
});

describe("{{lavadosUpgrade}} en el texto que sale", () => {
  it("en el SMS: 3 lavados con la Promo 4 (lavado sin cupón)", async () => {
    const venta = lavado();
    h.ventas = [venta];
    h.plantilla = { id: "p1", nombre: "Asunto", mensaje: "Suma {{lavadosUpgrade}} lavados mas para {{patente}} por $9.990." } as PlantillaWhatsapp;
    await ejecutarAccionRegla(regla("sms"), "d1", CLIENTE, venta.precio, undefined, undefined, undefined, undefined, venta);
    expect(h.sms).toEqual([{ telefono: CLIENTE.telefono, texto: "Suma 3 lavados mas para AB1234 por $9.990." }]);
  });

  it("en el correo: 2 lavados con la Promo 2 (lavado con descuento), en el asunto y en el cuerpo", async () => {
    const venta = lavado({ viaCupon: true, cuponCodigo: "ABC123" });
    h.ventas = [venta];
    h.plantilla = {
      id: "p1",
      nombre: "Te faltan {{lavadosUpgrade}} lavados",
      mensaje: "Suma {{lavadosUpgrade}} lavados para {{patente}} por $9.990.",
    } as PlantillaWhatsapp;
    await ejecutarAccionRegla(regla("correo"), "d1", CLIENTE, venta.precio, undefined, undefined, undefined, undefined, venta);
    expect(h.correos).toHaveLength(1);
    expect(h.correos[0].to).toBe(CLIENTE.email);
    expect(h.correos[0].subject).toBe("Te faltan 2 lavados");
    expect(h.correos[0].html).toContain("Suma 2 lavados para AB1234 por $9.990.");
  });

  // Sin número que poner, el mensaje no sale ("Suma  lavados"), tenga o no la
  // regla condicionSoloSiUpgradeDisponible.
  it("sin venta de origen, o con el upgrade apagado en $0, el mensaje no sale", async () => {
    const venta = lavado();
    h.ventas = [venta];
    h.plantilla = { id: "p1", nombre: "Asunto", mensaje: "Suma {{lavadosUpgrade}} lavados." } as PlantillaWhatsapp;
    await ejecutarAccionRegla(regla("sms"), "d1", CLIENTE);
    h.precios = [{ plan: "Upgrade a Promo 4 Lavados", normal: 0, promo: 0 }];
    await ejecutarAccionRegla(regla("sms"), "d2", CLIENTE, venta.precio, undefined, undefined, undefined, undefined, venta);
    expect(h.sms).toEqual([]);
    expect(h.marcados).toEqual([
      { id: "d1", estado: "omitido" },
      { id: "d2", estado: "omitido" },
    ]);
  });

  it("el que no usa la variable sale igual", async () => {
    h.plantilla = { id: "p1", nombre: "Asunto", mensaje: "Gracias por venir." } as PlantillaWhatsapp;
    await ejecutarAccionRegla(regla("sms"), "d1", CLIENTE);
    expect(h.sms[0].texto).toBe("Gracias por venir.");
  });
});
