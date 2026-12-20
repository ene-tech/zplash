import { beforeEach, describe, expect, it, vi } from "vitest";

// Pagar la hora recién agendada: el monto sale del token firmado, nunca del
// navegador, y una hora cancelada o ya pagada no llega a Transbank.

const m = vi.hoisted(() => ({ filas: [] as unknown[][], insertar: vi.fn(), crear: vi.fn(), estado: vi.fn(), nonGrato: false, cobrada: false }));
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => {
          const filas = Promise.resolve(m.filas.shift() ?? []);
          return Object.assign(filas, { limit: () => filas });
        },
      }),
    }),
    insert: () => ({ values: async (v: unknown) => m.insertar(v) }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
  }),
}));
vi.mock("@/lib/atribucion/guardar", () => ({ guardarAtribucionPendiente: async () => undefined }));
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientePorPatente: async () => ({ nonGrato: m.nonGrato }) }));
vi.mock("@/lib/pagos/pagoCitaAgendada", () => ({ TIPO_PAGO_CITA: "cita", citaYaCobrada: async () => m.cobrada }));
vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.2.3.4", rateLimited: async () => false }));
vi.mock("@/lib/transbank", () => ({ webpayTransaction: () => ({ create: m.crear, status: m.estado }) }));

import { NextRequest } from "next/server";
import { emitirPagoCita } from "@/lib/agendaPagoToken";
import { POST } from "./route";

const CITA = { patente: "AB1234", telefono: "+56911112222", estado: "agendado" };

async function pagar(cambios: object = {}) {
  const token = emitirPagoCita({ citaId: "agw-1", precio: 29990, servicio: "Lavado de chasis" });
  const res = await POST(
    new NextRequest("https://zplash.cl/api/pagos/webpay/crear-cita", {
      method: "POST",
      body: JSON.stringify({ token, tipoDocumento: "Boleta", ...cambios }),
    })
  );
  return { status: res.status, data: await res.json() };
}

describe("POST /api/pagos/webpay/crear-cita", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SESSION_SECRET", "secreto-de-prueba");
    m.filas = [[CITA], []];
    m.nonGrato = false;
    m.cobrada = false;
    m.crear.mockResolvedValue({ url: "https://webpay", token: "t" });
  });

  const noCobra = async (status: number, cambios?: object) => {
    expect((await pagar(cambios)).status).toBe(status);
    expect(m.crear).not.toHaveBeenCalled();
    expect(m.insertar).not.toHaveBeenCalled();
  };

  it("cobra el precio firmado aunque el navegador mande otro", async () => {
    const { data } = await pagar({ precio: 50, monto: 50, citaId: "agw-otra" });
    expect(data).toEqual({ url: "https://webpay", token: "t" });
    expect(m.crear.mock.calls[0][2]).toBe(29990);
    expect(m.insertar.mock.calls[1][0]).toMatchObject({ tipo: "cita", servicioId: "agw-1", monto: 29990, nombre: "Lavado de chasis", tipoDocumento: "Boleta" });
  });

  it("sin un token nuestro no abre el pago", () => noCobra(400, { token: "inventado.firma" }));
  it("factura sin datos no abre el pago", () => noCobra(400, { tipoDocumento: "Factura" }));
  it("hora cancelada no se cobra", () => {
    m.filas = [[{ ...CITA, estado: "cancelada" }]];
    return noCobra(409);
  });
  it("hora ya pagada no se cobra de nuevo", () => {
    m.filas = [[CITA], [{ estado: "aprobada", token: "t0" }]];
    return noCobra(409);
  });
  it("hora que el mesón ya cobró no se paga de nuevo", () => {
    m.cobrada = true;
    return noCobra(409);
  });
  it("un pago que Transbank cobró y no alcanzamos a registrar no se repite", () => {
    m.filas = [[CITA], [{ estado: "iniciada", token: "t0" }]];
    m.estado.mockResolvedValue({ status: "AUTHORIZED" });
    return noCobra(409);
  });
  it("un intento abandonado no impide pagar, tampoco si Transbank no contesta", async () => {
    for (const estado of [async () => ({ status: "INITIALIZED" }), async () => Promise.reject(new Error("sin red"))]) {
      m.filas = [[CITA], [{ estado: "iniciada", token: "t0" }]];
      m.estado.mockImplementation(estado);
      expect((await pagar()).status).toBe(200);
    }
  });
  it("cliente non grato no paga", () => {
    m.nonGrato = true;
    return noCobra(403);
  });
});
