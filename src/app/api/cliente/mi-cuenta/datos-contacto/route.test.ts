import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const cambiarNombre = vi.fn(async (..._args: unknown[]) => true);
const cambiarTelefono = vi.fn(async (..._args: unknown[]) => true);
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: async () => ({ email: "a@ejemplo.cl", clienteIds: ["c1"] }) }));
vi.mock("@/lib/cliente/cambiarContacto", () => ({
  cambiarNombreCuenta: (...a: unknown[]) => cambiarNombre(...a),
  cambiarTelefonoCuenta: (...a: unknown[]) => cambiarTelefono(...a),
}));
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientesPorEmail: async () => [] }));
vi.mock("@/lib/csrf", () => ({ origenValido: () => true }));
vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.1.1.1", rateLimited: async () => false }));

import { POST } from "./route";

const enviar = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/cliente/mi-cuenta/datos-contacto", { method: "POST", body: JSON.stringify(body) }));

describe("datos-contacto", () => {
  beforeEach(() => vi.clearAllMocks());

  it("guarda el nombre limpio", async () => {
    const res = await enviar({ nombre: "  Ana   María 🚗 Pérez ", nombreAnterior: "Ana" });
    expect(res.status).toBe(200);
    expect(cambiarNombre).toHaveBeenCalledWith("a@ejemplo.cl", ["c1"], "Ana María Pérez", "Ana");
  });

  it.each(["Transportes 3G & Cía.", "Bernardo O’Higgins"])("no mutila %j", async (nombre) => {
    await enviar({ nombre, nombreAnterior: "" });
    expect(cambiarNombre).toHaveBeenCalledWith("a@ejemplo.cl", ["c1"], nombre, "");
  });

  it.each(["", "1", "12345", "Sin nombre"])("rechaza el nombre %j", async (nombre) => {
    expect((await enviar({ nombre })).status).toBe(400);
    expect(cambiarNombre).not.toHaveBeenCalled();
  });

  it("no permite cambiar el correo", async () => {
    expect((await enviar({ email: "otro@ejemplo.cl" })).status).toBe(400);
    expect(cambiarNombre).not.toHaveBeenCalled();
    expect(cambiarTelefono).not.toHaveBeenCalled();
  });
});
