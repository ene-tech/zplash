import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import type { Cliente } from "@/types";
import type { OfertaPlan } from "@/lib/helpers";
import { PRECIO_UPGRADE_DESCUENTO, UPGRADE_DESCUENTO_KEY, precioLavadoUnicoWeb, precioZonaAspirado } from "@/lib/helpers";

// Lo que se fija acá: el monto que va a Transbank lo calcula el servidor con
// los precios de la base — un `monto` que venga en el body se ignora — y el
// carrito suma ítem por ítem lo mismo que queda registrado para /retorno.

const PRECIOS = [
  { plan: "Lavado único", normal: 9990, promo: 0 },
  { plan: "Uso Zona Aspirado Autoservicio", normal: 4990, promo: 0 },
];
const insertados: unknown[] = [];
const h = vi.hoisted(() => ({ cliente: null as Cliente | null, ofertas: {} as OfertaPlan }));
vi.mock("@/db", () => ({
  getDb: () => ({
    // El select de precios se await-ea directo sobre from().
    select: () => ({ from: () => Promise.resolve(PRECIOS) }),
    insert: () => ({ values: (v: unknown) => (insertados.push(v), Promise.resolve()) }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  }),
}));
vi.mock("@/lib/rateLimit", () => ({ rateLimited: () => Promise.resolve(false), clienteIp: () => "1.1.1.1" }));
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: () => Promise.resolve(null) }));
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientePorPatente: () => Promise.resolve(h.cliente) }));
vi.mock("@/lib/dataAccess/ofertasPlan", () => ({ calcularOfertasPlanDeCliente: () => Promise.resolve(h.ofertas) }));
vi.mock("@/lib/dataAccess/config", () => ({ getConfig: () => Promise.resolve({ diasGraciaPagoAtrasado: 0 }) }));
vi.mock("@/lib/pagos", () => ({ buscarCuponDescuentoPlan: () => Promise.resolve(null) }));
const create = vi.fn<(buyOrder: string, sessionId: string, monto: number, url: string) => Promise<{ url: string; token: string }>>(() =>
  Promise.resolve({ url: "https://webpay", token: "tok" })
);
vi.mock("@/lib/transbank", () => ({
  webpayTransaction: () => ({ create: (b: string, s: string, m: number, u: string) => create(b, s, m, u) }),
}));

import { POST } from "./route";

const preciosMap = Object.fromEntries(PRECIOS.map((p) => [p.plan, { normal: p.normal, promo: p.promo }]));
const pedir = (body: unknown) =>
  POST({ json: () => Promise.resolve(body), nextUrl: new URL("https://zplash.cl/api/pagos/webpay/crear") } as unknown as NextRequest);

describe("POST /api/pagos/webpay/crear", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertados.length = 0;
    h.cliente = null;
    h.ofertas = {};
  });

  it("ignora el monto que manda el cliente y cobra el precio de la base", async () => {
    const res = await pedir({ patente: "AB1234", telefono: "+56912345678", items: [{ tipo: "lavado_unico", monto: 1 }] });
    expect(res.status).toBe(200);
    expect(create.mock.calls[0][2]).toBe(precioLavadoUnicoWeb(preciosMap));
  });

  it("el carrito cobra la suma de sus ítems", async () => {
    await pedir({ patente: "AB1234", telefono: "+56912345678", items: [{ tipo: "lavado_unico" }, { tipo: "aspirado" }] });
    expect(create.mock.calls[0][2]).toBe(precioLavadoUnicoWeb(preciosMap) + precioZonaAspirado(preciosMap));
  });

  it("rechaza dos planes en la misma transacción", async () => {
    const res = await pedir({ patente: "AB1234", telefono: "+56912345678", items: [{ tipo: "renovacion" }, { tipo: "renovacion" }] });
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  // Sin celular el comprador web no queda asociado a su auto cuando después
  // escribe por WhatsApp (el bot busca la ficha por clientes.telefono).
  it("sin celular (o solo con el +569 precargado) no inicia el pago", async () => {
    for (const telefono of [undefined, "+569", "123"]) {
      const res = await pedir({ patente: "AB1234", telefono, items: [{ tipo: "lavado_unico" }] });
      expect(res.status).toBe(400);
    }
    expect(create).not.toHaveBeenCalled();
  });

  // Upgrade del lavado con descuento en la web (18-dic-2026): el precio y la
  // elegibilidad salen de calcularOfertasPlanDeCliente, igual que upgrade_pack.
  describe("upgrade_descuento", () => {
    const pedirUpgrade = (extra: Record<string, unknown> = {}) =>
      pedir({ patente: "AB1234", telefono: "+56912345678", items: [{ tipo: "upgrade_descuento", ...extra }] });

    it("cobra el precio del servidor e ignora el que mande el cliente", async () => {
      h.cliente = { id: "c1", nombre: "Juan", patente: "AB1234", creadoEn: "2026-01-01T00:00:00.000Z" };
      h.ofertas = { upgradeDescuento: { precio: PRECIO_UPGRADE_DESCUENTO, tickets: 2, vence: "2027-01-17T02:59:59.000Z" } };
      const res = await pedirUpgrade({ monto: 1 });
      expect(res.status).toBe(200);
      expect(create.mock.calls[0][2]).toBe(PRECIO_UPGRADE_DESCUENTO);
      // El nombre del ítem es el que /retorno convierte en el tipo de venta
      // "Upgrade a Promo 2 Lavados (Descuento) (Web)".
      expect(insertados[1]).toMatchObject([{ tipo: "upgrade_descuento", nombre: UPGRADE_DESCUENTO_KEY, monto: PRECIO_UPGRADE_DESCUENTO }]);
    });

    it("repetido en el mismo carrito no inicia el pago: va una vez por lavado", async () => {
      h.cliente = { id: "c1", nombre: "Juan", patente: "AB1234", creadoEn: "2026-01-01T00:00:00.000Z" };
      h.ofertas = { upgradeDescuento: { precio: PRECIO_UPGRADE_DESCUENTO, tickets: 2, vence: "2027-01-17T02:59:59.000Z" } };
      const res = await pedir({
        patente: "AB1234",
        telefono: "+56912345678",
        items: [{ tipo: "upgrade_descuento" }, { tipo: "upgrade_descuento" }],
      });
      expect(res.status).toBe(400);
      expect(create).not.toHaveBeenCalled();
    });

    it("sin la oferta vigente (o sin ficha) no inicia el pago", async () => {
      h.cliente = { id: "c1", nombre: "Juan", patente: "AB1234", creadoEn: "2026-01-01T00:00:00.000Z" };
      // Solo le corresponde el de la Promo 4: no sirve para cobrar este.
      h.ofertas = { upgradePack: { precio: 9990, tickets: 3, vence: "2027-01-17T02:59:59.000Z" } };
      expect((await pedirUpgrade()).status).toBe(400);
      h.cliente = null;
      expect((await pedirUpgrade()).status).toBe(400);
      expect(create).not.toHaveBeenCalled();
    });
  });

  it("guarda el celular en formato canónico para que /retorno lo pase a la ficha", async () => {
    await pedir({ patente: "AB1234", telefono: "9 1234 5678", items: [{ tipo: "lavado_unico" }] });
    expect(insertados[0]).toMatchObject({ telefono: "+56912345678" });
  });
});
