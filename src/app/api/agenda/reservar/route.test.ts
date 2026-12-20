import { beforeEach, describe, expect, it, vi } from "vitest";

// Quién puede agendar sin el código por SMS: solo quien ya entró a su cuenta,
// con un auto de esa cuenta y el celular que tiene registrado. Cualquier otra
// combinación tiene que pedir el código y no dejar ninguna cita.

const m = vi.hoisted(() => ({
  sesion: vi.fn(),
  fichas: vi.fn(),
  origen: vi.fn(),
  reservar: vi.fn(),
  sms: vi.fn(),
  verificar: vi.fn(),
  limite: vi.fn(),
}));
vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: m.sesion }));
vi.mock("@/lib/csrf", () => ({ origenValido: m.origen }));
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientePorPatente: async () => null, getClientesByIds: m.fichas }));
vi.mock("@/lib/dataAccess/agendaWeb", () => ({
  conjuntoParaAgendar: async () => ({ servicioIds: ["s1"], nombre: "Chasis", precio: 29990, duracion: 120, eligeTamano: true }),
  esTamano: (t: unknown) => t === "m",
  motivoNoReservable: async () => null,
  reservarSinPago: m.reservar,
}));
vi.mock("@/lib/agendaCodigoSms", () => ({
  CAMPANA_SMS_CODIGO_AGENDA: "codigo",
  emitirCodigoAgenda: () => ({ codigo: "123456", comprobante: "firma" }),
  textoSmsCodigoAgenda: (c: string) => c,
  verificarCodigoAgenda: m.verificar,
}));
vi.mock("@/lib/agendaPagoToken", () => ({ emitirPagoCita: (p: object) => JSON.stringify(p) }));
vi.mock("@/lib/sms/enviar", () => ({ enviarSms: m.sms }));
vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.2.3.4", rateLimited: async (clave: string) => m.limite(clave) }));

import { POST } from "./route";

const CUERPO = { patente: "AB1234", nombre: "Ana", telefono: "+56911112222", servicioId: "s1", tamano: "m", fecha: "2027-01-05", hora: "10:00" };

async function agendar(cambios: object = {}) {
  const res = await POST(
    new Request("https://zplash.cl/api/agenda/reservar", {
      method: "POST",
      body: JSON.stringify({ ...CUERPO, ...cambios }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any
  );
  return { status: res.status, data: await res.json() };
}

describe("POST /api/agenda/reservar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.origen.mockReturnValue(true);
    m.sesion.mockResolvedValue({ clienteIds: ["c1"], email: "ana@ejemplo.com" });
    m.fichas.mockResolvedValue([{ id: "c1", patente: "AB1234", telefono: "9 1111 2222" }]);
    m.reservar.mockResolvedValue({ ok: true, citaId: "agw-1", fechaHora: "2027-01-05T13:00:00.000Z", clienteId: "c1" });
    m.sms.mockResolvedValue({ ok: true });
    m.verificar.mockReturnValue("ok");
    m.limite.mockReturnValue(false);
  });

  const pideCodigo = async (cambios?: object) => {
    const { data } = await agendar(cambios);
    expect(data).toEqual({ codigoEnviado: true, comprobante: "firma" });
    expect(m.reservar).not.toHaveBeenCalled();
  };

  it("con su cuenta, su auto y su celular agenda sin código", async () => {
    const { data } = await agendar();
    expect(data).toEqual({
      ok: true,
      citaId: "agw-1",
      precio: 29990,
      // 10% menos por pagar online, y es lo que queda firmado para cobrar.
      precioOnline: 26991,
      tokenPago: JSON.stringify({ citaId: "agw-1", precio: 26991, servicio: "Chasis" }),
    });
    expect(m.verificar).not.toHaveBeenCalled();
    // Solo la confirmación: no se gasta un SMS de código.
    expect(m.sms).toHaveBeenCalledTimes(1);
  });

  it("sin sesión pide el código", async () => {
    m.sesion.mockResolvedValue(null);
    await pideCodigo();
  });

  it("con un auto que no es de la cuenta pide el código", () => pideCodigo({ patente: "ZZ9999" }));

  it("con un celular distinto al registrado pide el código", () => pideCodigo({ telefono: "+56933334444" }));

  it("pasados los intentos del día de la cuenta pide el código", async () => {
    m.limite.mockImplementation((clave: string) => clave === "agenda-cuenta:ana@ejemplo.com");
    await pideCodigo();
  });

  it("desde otro sitio pide el código aunque haya sesión", async () => {
    m.origen.mockReturnValue(false);
    await pideCodigo();
  });

  it("con un código malo no agenda, tampoco con sesión", async () => {
    m.verificar.mockReturnValue("incorrecto");
    const { status } = await agendar({ codigo: "000000", comprobante: "firma" });
    expect(status).toBe(400);
    expect(m.reservar).not.toHaveBeenCalled();
  });
});
