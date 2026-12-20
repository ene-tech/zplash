import { beforeEach, describe, expect, it, vi } from "vitest";

// El cliente no puede cancelar solo una hora que ya pagó: hay plata que devolver.

const m = vi.hoisted(() => ({ status: vi.fn(), cobrada: [] as object[], pagos: [] as object[], cambios: [] as object[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => db }));
vi.mock("@/lib/transbank", () => ({ webpayTransaction: () => ({ status: m.status }) }));

import { citas, pagosWebpay } from "@/db/schema";
import { cancelarCita } from "./citasCliente";

const cita = { id: "c1", estado: "agendado", fechaHora: "2099-01-05T13:00:00.000Z", notas: "Auto: Yaris", telefono: "+56911112222" };
const filas = (tabla: unknown) => (tabla === citas ? [cita] : tabla === pagosWebpay ? m.pagos : m.cobrada);
const consulta = (r: object[]): object => Object.assign(Promise.resolve(r), { where: () => consulta(r), limit: () => consulta(r), for: () => consulta(r), innerJoin: () => consulta(r) });
const db = {
  select: () => ({ from: (t: unknown) => consulta(filas(t)) }),
  update: () => ({ set: (v: object) => ({ where: async () => void m.cambios.push(v) }) }),
  transaction: (f: (tx: unknown) => unknown) => f(db),
};
const cancelar = (telefonos: (string | null)[] = ["+56911112222"]) => cancelarCita(db as never, "c1", { clienteIds: [], patentes: ["AB1234"], telefonos });

describe("cancelarCita", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(m, { cobrada: [], pagos: [], cambios: [] });
  });

  it("sin pagos la cancela y lo deja anotado al final", async () => {
    expect(await cancelar()).toEqual({ ok: true });
    expect(m.cambios).toEqual([{ estado: "cancelada", notas: "Auto: Yaris · cancelada por el cliente en la app" }]);
  });

  it("con la patente pero sin el celular que agendó no se toca: puede ser de otra persona", async () => {
    expect(await cancelar([null, "+56933334444"])).toEqual({ ok: false, motivo: "otro_celular" });
    expect(m.cambios).toEqual([]);
  });

  it("con un pago online aprobado, aunque no tenga venta, no la cancela", async () => {
    m.pagos = [{ estado: "aprobada", token: "t" }];
    expect(await cancelar()).toEqual({ ok: false, motivo: "pagada" });
    expect(m.cambios).toEqual([]);
  });

  it("si Transbank ya cobró y no lo hemos registrado, tampoco", async () => {
    m.pagos = [{ estado: "iniciada", token: "t" }];
    m.status.mockResolvedValueOnce({ status: "AUTHORIZED" });
    expect(await cancelar()).toEqual({ ok: false, motivo: "pagada" });
    expect(m.cambios).toEqual([]);
  });

  it("un pago abandonado no impide cancelar", async () => {
    m.pagos = [{ estado: "iniciada", token: "t" }];
    m.status.mockRejectedValueOnce(new Error("token vencido"));
    expect(await cancelar()).toEqual({ ok: true });
  });
});
