import { beforeEach, describe, expect, it, vi } from "vitest";

// El cliente mueve o cancela su hora: solo con su sesión, y siempre con las
// patentes y fichas de la sesión, nunca con lo que mande el navegador.

const m = vi.hoisted(() => ({ sesion: vi.fn(), origen: vi.fn(), limite: vi.fn(), gestionable: vi.fn(), cambiar: vi.fn(), cancelar: vi.fn(), libres: vi.fn() }));
vi.mock("@/db", () => ({ getDb: () => "db" }));
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: m.sesion }));
vi.mock("@/lib/csrf", () => ({ origenValido: m.origen }));
vi.mock("@/lib/rateLimit", () => ({ rateLimited: async () => m.limite() }));
vi.mock("@/lib/dataAccess/clientes", () => ({ getClientesByIds: async () => [{ id: "c1", patente: "AB1234" }, { id: "c2", patente: "" }] }));
vi.mock("@/lib/dataAccess/agendaWeb", () => ({ disponibilidadWeb: m.libres }));
vi.mock("@/lib/dataAccess/citasCliente", () => ({ citaGestionable: m.gestionable, cambiarHoraCita: m.cambiar, cancelarCita: m.cancelar }));

import { NextRequest } from "next/server";
import { GET, POST } from "./route";

const DUENO = expect.objectContaining({ clienteIds: ["c1", "c2"], patentes: ["AB1234"] });
const enviar = async (cuerpo: object) => {
  const res = await POST(new NextRequest("https://zplash.cl/api/cliente/mi-cuenta/cita", { method: "POST", body: JSON.stringify(cuerpo) }));
  return { status: res.status, data: await res.json() };
};

describe("/api/cliente/mi-cuenta/cita", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.sesion.mockResolvedValue({ clienteIds: ["c1", "c2"], email: "ana@ejemplo.com" });
    m.origen.mockReturnValue(true);
    m.limite.mockReturnValue(false);
    m.cambiar.mockResolvedValue({ ok: true });
    m.cancelar.mockResolvedValue({ ok: true });
  });

  it("cambia y cancela con la cuenta de la sesión, sin creerle al cuerpo", async () => {
    expect((await enviar({ id: "x", accion: "cambiar", fecha: "2027-01-05", hora: "10:00", patentes: ["ZZ9999"] })).status).toBe(200);
    expect(m.cambiar).toHaveBeenCalledWith("db", "x", DUENO, "2027-01-05", "10:00");
    expect((await enviar({ id: "x", accion: "cancelar" })).status).toBe(200);
    expect(m.cancelar).toHaveBeenCalledWith("db", "x", DUENO);
  });

  it("sin sesión, desde otro sitio, con muchos intentos o sin hora no toca nada", async () => {
    m.sesion.mockResolvedValueOnce(null);
    expect((await enviar({ id: "x", accion: "cancelar" })).status).toBe(401);
    m.origen.mockReturnValueOnce(false);
    expect((await enviar({ id: "x", accion: "cancelar" })).status).toBe(403);
    m.limite.mockReturnValueOnce(true);
    expect((await enviar({ id: "x", accion: "cancelar" })).status).toBe(429);
    expect((await enviar({ id: "x", accion: "cambiar", fecha: "mañana", hora: "10:00" })).status).toBe(400);
    expect((await enviar({ id: "x", accion: "borrar", fecha: "2027-01-05", hora: "10:00" })).status).toBe(400);
    expect(m.cambiar).not.toHaveBeenCalled();
    expect(m.cancelar).not.toHaveBeenCalled();
  });

  it("la hora pagada no se cancela sola: manda al WhatsApp", async () => {
    m.cancelar.mockResolvedValue({ ok: false, motivo: "pagada" });
    const { status, data } = await enviar({ id: "x", accion: "cancelar" });
    expect(status).toBe(409);
    expect(data.error).toMatch(/pagada.*WhatsApp/);
  });

  it("al ofrecer horas no incluye la que ya tiene, y no se estorba a sí misma", async () => {
    // 5 de enero a las 10:00 en Chile (UTC-3).
    m.gestionable.mockResolvedValue({ ok: true, cita: { id: "x", duracionMinutos: 120, fechaHora: "2027-01-05T13:00:00.000Z" } });
    m.libres.mockResolvedValue([
      { fecha: "2027-01-05", horas: ["10:00"], jornada: null },
      { fecha: "2027-01-06", horas: ["10:00", "10:30"], jornada: null },
    ]);
    const res = await GET(new NextRequest("https://zplash.cl/api/cliente/mi-cuenta/cita?id=x"));
    expect(await res.json()).toEqual({ duracion: 120, dias: [{ fecha: "2027-01-06", horas: ["10:00", "10:30"], jornada: null }] });
    expect(m.libres).toHaveBeenCalledWith("db", 120, expect.any(Date), "x");
  });
});
