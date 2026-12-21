import { beforeEach, describe, expect, it, vi } from "vitest";

// Lo que se fija acá: el alias solo se guarda en una patente de la propia
// cuenta, limpio, y vacío se guarda como "sin alias".

const { estado } = vi.hoisted(() => ({
  estado: { set: null as unknown, filas: [] as unknown[], origenOk: true, sesion: null as unknown },
}));

vi.mock("@/db", () => ({
  getDb: () => ({
    update: () => ({
      set: (s: unknown) => {
        estado.set = s;
        return { where: () => ({ returning: () => Promise.resolve([...estado.filas]) }) };
      },
    }),
  }),
}));
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: () => Promise.resolve(estado.sesion) }));
vi.mock("@/lib/csrf", () => ({ origenValido: () => estado.origenOk }));
vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.2.3.4", rateLimited: () => false }));

import { POST } from "./route";

function pedir(body: unknown) {
  return POST(
    new Request("https://zplash.cl/api/cliente/mi-cuenta/alias-vehiculo", {
      method: "POST",
      body: JSON.stringify(body),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any
  );
}

describe("POST /api/cliente/mi-cuenta/alias-vehiculo", () => {
  beforeEach(() => {
    estado.set = null;
    estado.filas = [{ id: "c1" }];
    estado.origenOk = true;
    estado.sesion = { email: "ana@ejemplo.com", clienteIds: ["c1", "c2"] };
  });

  it("guarda el alias limpio", async () => {
    const res = await pedir({ patente: "ab1234", alias: "  Camioneta   de Pedro " });
    expect(res.status).toBe(200);
    expect(estado.set).toEqual({ alias: "Camioneta de Pedro" });
    expect(await res.json()).toEqual({ ok: true, alias: "Camioneta de Pedro" });
  });

  it("alias vacío lo borra", async () => {
    const res = await pedir({ patente: "AB1234", alias: "   " });
    expect(res.status).toBe(200);
    expect(estado.set).toEqual({ alias: null });
  });

  it("sin sesión no guarda nada", async () => {
    estado.sesion = null;
    const res = await pedir({ patente: "AB1234", alias: "X" });
    expect(res.status).toBe(401);
    expect(estado.set).toBeNull();
  });

  it("desde otro origen no guarda nada", async () => {
    estado.origenOk = false;
    const res = await pedir({ patente: "AB1234", alias: "X" });
    expect(res.status).toBe(403);
    expect(estado.set).toBeNull();
  });

  it("una patente que no es de la cuenta responde 404", async () => {
    estado.filas = [];
    const res = await pedir({ patente: "ZZ9999", alias: "Ajena" });
    expect(res.status).toBe(404);
  });
});
