import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Lo que se fija acá: el primer cobro de una tarjeta recién inscrita usa la
// promoción que le calza al cliente, y "Sin plan" (nunca contrató, vencimiento
// nulo) también tiene una — el upgrade desde el lavado único que acaba de
// pagar. Ese cliente ve el botón de upgrade en Mi Cuenta, no tiene tarjeta
// guardada, así que el pago pasa por acá: si esta ruta lo trata como
// contratación normal, le cobra el plan completo en vez de la diferencia.

let suscripcionEnBase: Record<string, unknown> = {};
const actualizaciones: Record<string, unknown>[] = [];
const escrito = vi.fn();
const condicion = vi.fn<(w: SQL) => void>();
const fakeDb = {
  select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([suscripcionEnBase]) }) }) }),
  update: () => ({
    set: (v: Record<string, unknown>) => {
      actualizaciones.push(v);
      escrito(v);
      return {
        where: (w: SQL) => {
          condicion(w);
          // Promesa (los update de siempre) que además sabe hacer returning()
          // (la rama de compra, que solo cobra si activó la fila).
          return Object.assign(Promise.resolve(), { returning: () => Promise.resolve([{ id: "s1" }]) });
        },
      };
    },
  }),
};
vi.mock("@/db", () => ({ getDb: () => fakeDb }));

const inscripcionOk = { response_code: 0, tbk_user: "tbk1", card_type: "Visa", card_number: "4321" };
const finish = vi.fn<() => Promise<{ response_code: number; tbk_user?: string }>>();
vi.mock("@/lib/transbank", () => ({
  oneclickInscription: () => ({
    finish: () => finish(),
  }),
}));

const mockCliente = vi.fn();
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientePorPatente: () => mockCliente(), registrarAceptacionPoliticas: async () => {} }));

const mockOferta = vi.fn();
vi.mock("@/lib/dataAccess/ofertasPlan", () => ({ calcularOfertasPlanDeCliente: () => mockOferta() }));

const cobrarOferta = vi.fn<(patente: string, tipo: string, monto: number) => Promise<{ estado: string }>>();
const cobrarSuscripcion = vi.fn(() => Promise.resolve({ estado: "aprobada" }));
cobrarOferta.mockResolvedValue({ estado: "aprobada" });
const cobrarCompra = vi.fn((..._a: unknown[]) => Promise.resolve<{ estado: string; buyOrder?: string }>({ estado: "aprobada", buyOrder: "co1" }));
const migrarWoo = vi.fn();
vi.mock("@/lib/pagos", () => ({
  ErrorCompraOneclick: class extends Error {},
  MSG_LAVADO_SIN_CONFIRMAR: "sin confirmar",
  cobrarCompraOneclick: (...a: unknown[]) => cobrarCompra(...a),
  esConceptoCompraOneclick: (v: unknown) => v === "lavado_unico" || v === "promo_2_lavados" || v === "promo_5_lavados",
  cobrarOfertaOneclick: (patente: string, tipo: string, monto: number) => cobrarOferta(patente, tipo, monto),
  cobrarSuscripcion: () => cobrarSuscripcion(),
  otorgarTicketReactivacion: () => Promise.resolve(null),
  cancelarSuscripcionWooCommerceLegacy: () => Promise.resolve({ cancelada: false, ids: [] }),
  migrarDeWooCommerceLegacy: () => migrarWoo(),
}));

import { INSCRIPCION_FALLIDA } from "@/lib/helpers";
import { GET } from "./route";

function retorno(token = "t1") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return GET({ nextUrl: new URL(`https://zplash.cl/api/pagos/oneclick/inscripcion/retorno?TBK_TOKEN=${token}`) } as any);
}

describe("GET /api/pagos/oneclick/inscripcion/retorno", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actualizaciones.length = 0;
    suscripcionEnBase = { id: "s1", patente: "AB1234", email: "ana@ejemplo.cl", estado: "pendiente", username: "AB1234" };
    mockOferta.mockResolvedValue({});
    finish.mockResolvedValue(inscripcionOk);
  });

  it("cliente sin plan con upgrade a Promo 4 Lavados -> la inscripción cobra el plan, no los tickets", async () => {
    // El upgrade son tickets y se paga por Webpay desde Mi Cuenta: no es una
    // promoción de primer cobro de la tarjeta.
    mockCliente.mockResolvedValue({ id: "c1", patente: "AB1234", plan: "", vencimiento: null });
    mockOferta.mockResolvedValue({ upgradePack: { precio: 9990, tickets: 3, vence: "2026-02-04T10:00:00.000Z" } });

    await retorno();

    expect(cobrarOferta).not.toHaveBeenCalled();
    expect(cobrarSuscripcion).toHaveBeenCalled();
  });

  it("cliente vencido con promo de reactivación -> cobra la promo", async () => {
    mockCliente.mockResolvedValue({ id: "c1", patente: "AB1234", plan: "Plan X5", vencimiento: "2020-01-01" });
    mockOferta.mockResolvedValue({ reactivacion: { precio: 15990 } });

    await retorno();

    expect(cobrarOferta).toHaveBeenCalledWith("AB1234", "reactivacion", 15990);
  });

  it("cliente con plan vigente -> cobra el ciclo normal, sin calcular ofertas", async () => {
    const enUnMes = new Date(Date.now() + 30 * 86400000).toISOString();
    mockCliente.mockResolvedValue({ id: "c1", patente: "AB1234", plan: "Plan X5", vencimiento: enUnMes });

    await retorno();

    expect(cobrarSuscripcion).toHaveBeenCalled();
    expect(cobrarOferta).not.toHaveBeenCalled();
    expect(mockOferta).not.toHaveBeenCalled();
    expect(actualizaciones).toContainEqual(expect.objectContaining({ estado: "activa", soloCompras: false }));
  });

  // Compra de tickets en /pagar con "guardar mi tarjeta": la tarjeta queda solo
  // para compras (sin fecha de cobro, sin plan) y se cobra esa compra. Aunque
  // la patente tenga plan vigente: esa tarjeta no le renueva nada.
  describe("compra guardando la tarjeta", () => {
    beforeEach(() => {
      suscripcionEnBase = { ...suscripcionEnBase, estado: "pendiente_solo_tarjeta", compraPendiente: "promo_5_lavados", tokenInscripcion: "t1" };
      const enUnMes = new Date(Date.now() + 30 * 86400000).toISOString();
      mockCliente.mockResolvedValue({ id: "c1", patente: "AB1234", plan: "Plan X5", vencimiento: enUnMes });
    });

    it("guarda la tarjeta solo para compras, sin fecha de cobro, y cobra el pack", async () => {
      const res = await retorno();

      expect(actualizaciones).toContainEqual(
        expect.objectContaining({ estado: "activa", soloCompras: true, proximoCobro: null, compraPendiente: null, tbkUser: "tbk1" })
      );
      expect(cobrarCompra).toHaveBeenCalledWith({ patente: "AB1234", concepto: "promo_5_lavados", trasInscribir: true });
      expect(cobrarSuscripcion).not.toHaveBeenCalled();
      expect(cobrarOferta).not.toHaveBeenCalled();
      // No es una renovación: no se migra (ni cancela) la suscripción de Woo.
      expect(migrarWoo).not.toHaveBeenCalled();
      expect(res.headers.get("location")).toMatch(/estado=ok&buyOrder=co1/);
    });

    it("cobro rechazado: la tarjeta queda guardada y se avisa el rechazo", async () => {
      cobrarCompra.mockResolvedValueOnce({ estado: "rechazada" });
      const res = await retorno();
      expect(res.headers.get("location")).toMatch(/estado=compra_rechazada/);
    });

    it("sin respuesta del banco: pide no reintentar", async () => {
      cobrarCompra.mockRejectedValueOnce(new Error("sin confirmar"));
      const res = await retorno();
      expect(res.headers.get("location")).toMatch(/estado=compra_error/);
    });
  });

  // Lo que lee el aviso del mesón (ver planAMedias).
  describe("Transbank devuelve la inscripción sin tarjeta", () => {
    beforeEach(() => finish.mockResolvedValue({ response_code: -1 }));

    it.each([
      ["quería el plan", { estado: "pendiente" }, "cancelada", INSCRIPCION_FALLIDA.plan],
      ["ex cliente, con su tarjeta vieja en la fila", { estado: "pendiente", tbkUser: "viejo" }, "cancelada", INSCRIPCION_FALLIDA.plan],
      ["solo guardaba la tarjeta", { estado: "pendiente_solo_tarjeta" }, "cancelada", INSCRIPCION_FALLIDA.soloTarjeta],
      ["suspendida que quería volver al plan", { estado: "suspendida", tbkUser: "viejo" }, "suspendida", INSCRIPCION_FALLIDA.plan],
      ["activa que cambiaba de tarjeta", { estado: "activa", tbkUser: "viejo" }, "activa", null],
    ])("%s", async (_, fila, estado, tokenInscripcion) => {
      suscripcionEnBase = { ...suscripcionEnBase, tokenInscripcion: "t1", ...fila };
      await retorno();
      expect(escrito).toHaveBeenCalledTimes(1);
      expect(escrito).toHaveBeenCalledWith(expect.objectContaining({ estado, tokenInscripcion }));
      expect(cobrarSuscripcion).not.toHaveBeenCalled();
    });

    it("solo escribe si el token sigue en la fila: otro aviso simultáneo pudo activarla y cobrarla", async () => {
      suscripcionEnBase = { ...suscripcionEnBase, tokenInscripcion: "t1#solo" };
      await retorno();
      const { sql, params } = new PgDialect().sqlToQuery(condicion.mock.calls[0][0]);
      expect(sql).toContain('"token_inscripcion" = ');
      expect(params).toEqual(["s1", "t1#solo"]);
    });

    it("la marca mandada como token no calza con ninguna fila", async () => {
      await retorno(INSCRIPCION_FALLIDA.plan);
      expect(finish).not.toHaveBeenCalled();
      expect(escrito).not.toHaveBeenCalled();
    });
  });
});
