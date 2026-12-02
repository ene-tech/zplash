import { beforeEach, describe, expect, it, vi } from "vitest";

// Ruta pública que reparte plata (emite cupones de descuento), así que lo que
// se fija acá es la puerta: que un cliente ya registrado no pueda sacar el
// descuento de primera vez, y que un fallo del correo no invalide un cupón
// que ya quedó emitido en la base.
const mockBuscarClientePorPatente = vi.fn();
vi.mock("@/lib/dataAccess/clientes", () => ({
  buscarClientePorPatente: (p: string) => mockBuscarClientePorPatente(p),
}));

const mockEmitirCupon = vi.fn();
const mockYaReferida = vi.fn();
vi.mock("@/lib/dataAccess", () => ({
  emitirCuponDescuentoPrimeraVez: (opts: unknown) => mockEmitirCupon(opts),
  patenteYaFueReferida: (p: string) => mockYaReferida(p),
  getConfig: () =>
    Promise.resolve({ descuentoPrimeraVezValor: 3000, descuentoPrimeraVezDiasValidez: 7, descuentoReferidoValor: 5000, descuentoReferidoDiasValidez: 30 }),
}));

const mockEnviar = vi.fn();
vi.mock("@/lib/mailing/proveedor", () => ({
  enviarCorreoTransaccional: (envio: unknown) => mockEnviar(envio),
}));

const mockEnviarSms = vi.fn();
const mockYaTieneSms = vi.fn();
vi.mock("@/lib/sms/enviar", async () => ({
  enviarSms: (opts: unknown) => mockEnviarSms(opts),
  msisdnChile: (t: string) => (/^569\d{8}$/.test(t.replace(/\D/g, "")) ? t.replace(/\D/g, "") : null),
}));
vi.mock("@/lib/dataAccess/sms", () => ({
  telefonoTieneSmsDeCampana: (m: string, c: string) => mockYaTieneSms(m, c),
}));

vi.mock("@/lib/csrf", () => ({ origenValido: () => true }));
vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.2.3.4", rateLimited: () => false }));

import { POST } from "./route";

function pedir(body: unknown) {
  return POST(
    new Request("https://zplash.cl/api/cliente/descuento-bienvenida", {
      method: "POST",
      body: JSON.stringify(body),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any
  );
}

describe("POST /api/cliente/descuento-bienvenida", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBuscarClientePorPatente.mockResolvedValue(null);
    mockYaReferida.mockResolvedValue(false);
    mockEnviar.mockResolvedValue({ ok: true });
    mockEnviarSms.mockResolvedValue({ ok: true });
    mockYaTieneSms.mockResolvedValue(false);
    mockEmitirCupon.mockResolvedValue({
      codigo: "ABC234",
      valor: 3000,
      fechaCaducidad: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
  });

  it("emite el cupón con el monto y la vigencia de la config", async () => {
    const res = await pedir({ patente: "ab1234", email: "Nuevo@Ejemplo.CL" });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toMatchObject({ ok: true, codigo: "ABC234", correoEnviado: true });
    expect(mockEmitirCupon).toHaveBeenCalledWith(
      expect.objectContaining({ patente: "AB1234", valor: 3000, diasValidez: 7 })
    );
    expect(mockEnviar).toHaveBeenCalledWith(expect.objectContaining({ to: "nuevo@ejemplo.cl" }));
  });

  it("saluda por el nombre en el correo, sin dejar pasar links", async () => {
    await pedir({ nombre: "  María   José ", patente: "AB1234", email: "nuevo@ejemplo.cl" });
    expect(mockEnviar.mock.calls[0][0].html).toContain("¡Hola <strong>María José</strong>!");

    await pedir({ nombre: "https://malo.com/<b>", patente: "AB1234", email: "nuevo@ejemplo.cl" });
    expect(mockEnviar.mock.calls[1][0].html).not.toContain("malo.com");
  });

  it("no emite nada si la patente ya es de un cliente y no viene invitada", async () => {
    mockBuscarClientePorPatente.mockResolvedValue({ id: "c1", patente: "AB1234" });

    const res = await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl" });

    expect(res.status).toBe(409);
    expect(mockEmitirCupon).not.toHaveBeenCalled();
    expect(mockEnviar).not.toHaveBeenCalled();
  });

  it("un cliente actual sí recibe el regalo si llega con el link de un amigo, una sola vez", async () => {
    mockBuscarClientePorPatente.mockImplementation((p: string) => Promise.resolve({ id: p, patente: p }));

    const res = await pedir({ patente: "AB1234", email: "cliente@ejemplo.cl", ref: "CD5678" });
    expect(res.status).toBe(200);
    expect(mockEmitirCupon).toHaveBeenLastCalledWith(expect.objectContaining({ patente: "AB1234", nombreLote: "Referido - CD5678" }));

    mockYaReferida.mockResolvedValue(true);
    mockEmitirCupon.mockClear();
    expect((await pedir({ patente: "AB1234", email: "cliente@ejemplo.cl", ref: "EF9012" })).status).toBe(409);
    expect(mockEmitirCupon).not.toHaveBeenCalled();
  });

  it("una patente nueva invitada por dos amigos: solo el primero queda como referidor", async () => {
    mockBuscarClientePorPatente.mockImplementation((p: string) => Promise.resolve(p === "AB1234" ? null : { id: p, patente: p }));
    mockYaReferida.mockResolvedValue(true);

    expect((await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", ref: "EF9012" })).status).toBe(409);
    expect(mockEmitirCupon).not.toHaveBeenCalled();
  });

  it("rechaza patente o correo inválidos sin tocar la base", async () => {
    expect((await pedir({ patente: "XX", email: "nuevo@ejemplo.cl" })).status).toBe(400);
    expect((await pedir({ patente: "AB1234", email: "no-es-mail" })).status).toBe(400);
    expect(mockEmitirCupon).not.toHaveBeenCalled();
  });

  it("marca el cupón con quien invitó solo si el ref es un cliente", async () => {
    mockBuscarClientePorPatente.mockImplementation((p: string) => Promise.resolve(p === "CD5678" ? { id: "c2", patente: "CD5678" } : null));

    await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", ref: "cd5678" });
    expect(mockEmitirCupon).toHaveBeenLastCalledWith(expect.objectContaining({ nombreLote: "Referido - CD5678", valor: 5000, diasValidez: 30 }));

    await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", ref: "ZZ9999" });
    expect(mockEmitirCupon).toHaveBeenLastCalledWith(expect.objectContaining({ nombreLote: "Web - Primera vez", valor: 3000, diasValidez: 7 }));
  });

  it("sin celular no manda SMS", async () => {
    const data = await (await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl" })).json();
    expect(data.smsEnviado).toBe(false);
    expect(mockEnviarSms).not.toHaveBeenCalled();
  });

  it("con celular manda el código por SMS, aunque venga sin el 56", async () => {
    const data = await (await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", telefono: "9 1234 5678" })).json();
    expect(data.smsEnviado).toBe(true);
    expect(mockEnviarSms).toHaveBeenCalledWith(expect.objectContaining({ telefono: "56912345678", campana: "landing-bienvenida" }));
    expect(mockEnviarSms.mock.calls[0][0].texto).toContain("ABC234");
  });

  it("un celular que ya recibió este SMS no recibe otro", async () => {
    mockYaTieneSms.mockResolvedValue(true);
    const data = await (await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", telefono: "+56 9 1234 5678" })).json();
    expect(data).toMatchObject({ ok: true, smsEnviado: false });
    expect(mockEnviarSms).not.toHaveBeenCalled();
  });

  it("un celular inválido no frena el descuento, solo no manda SMS", async () => {
    const res = await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", telefono: "1234" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, smsEnviado: false });
    expect(mockEnviarSms).not.toHaveBeenCalled();
  });

  it("acepta el celular con el 0 de adelante", async () => {
    await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl", telefono: "09 1234 5678" });
    expect(mockEnviarSms).toHaveBeenCalledWith(expect.objectContaining({ telefono: "56912345678" }));
  });

  it("devuelve el código igual si el correo no sale", async () => {
    mockEnviar.mockResolvedValue({ ok: false, error: "no configurado" });

    const res = await pedir({ patente: "AB1234", email: "nuevo@ejemplo.cl" });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data).toMatchObject({ ok: true, codigo: "ABC234", correoEnviado: false });
  });
});
