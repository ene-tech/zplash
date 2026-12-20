import { beforeEach, describe, expect, it, vi } from "vitest";
import { DURACION_PAGO_CITA_MS, emitirPagoCita, leerPagoCita } from "./agendaPagoToken";

const PAGO = { citaId: "agw-1", precio: 29990, servicio: "Lavado de chasis" };

describe("token para pagar una hora agendada", () => {
  beforeEach(() => vi.stubEnv("SESSION_SECRET", "secreto-de-prueba"));

  it("devuelve lo mismo que se firmó", () => {
    expect(leerPagoCita(emitirPagoCita(PAGO))).toEqual(PAGO);
  });

  it("no acepta un precio cambiado por el cliente", () => {
    const [, firma] = emitirPagoCita(PAGO).split(".");
    const barato = Buffer.from(JSON.stringify({ ...PAGO, precio: 50, e: Date.now() + 60_000 })).toString("base64url");
    expect(leerPagoCita(`${barato}.${firma}`)).toBeNull();
  });

  it("vence", () => {
    const token = emitirPagoCita(PAGO, 0);
    expect(leerPagoCita(token, DURACION_PAGO_CITA_MS)).toEqual(PAGO);
    expect(leerPagoCita(token, DURACION_PAGO_CITA_MS + 1)).toBeNull();
  });

  it("no acepta basura ni la firma de otro secreto", () => {
    expect(leerPagoCita("")).toBeNull();
    expect(leerPagoCita("hola.mundo")).toBeNull();
    const token = emitirPagoCita(PAGO);
    vi.stubEnv("SESSION_SECRET", "otro");
    expect(leerPagoCita(token)).toBeNull();
  });
});
