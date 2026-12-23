import { beforeEach, describe, expect, it, vi } from "vitest";

// Lo que se fija acá es quién puede gastar la tarjeta guardada sin escribirla:
// solo una sesión de Mi Cuenta dueña de la patente, nunca un cliente non grato,
// y solo para un lavado o un pack de tickets (no planes ni montos inventados).

let sesion: { email: string; clienteIds: string[] } | null = null;
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: () => Promise.resolve(sesion) }));

let cliente: Record<string, unknown> | null = null;
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientePorPatente: () => Promise.resolve(cliente) }));

vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.1.1.1", rateLimited: () => Promise.resolve(false) }));

const { cobrar, ErrorCompraOneclick } = vi.hoisted(() => ({
  cobrar: vi.fn((..._args: unknown[]) => Promise.resolve<{ estado: "aprobada" | "rechazada" }>({ estado: "aprobada" })),
  ErrorCompraOneclick: class extends Error {},
}));
vi.mock("@/lib/pagos", () => ({
  cobrarCompraOneclick: (...args: unknown[]) => cobrar(...args),
  ErrorCompraOneclick,
  esConceptoCompraOneclick: (v: unknown) => v === "lavado_unico" || v === "promo_2_lavados" || v === "promo_5_lavados",
}));

import { POST } from "./route";

function pedir(body: Record<string, unknown>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return POST(new Request("https://zplash.cl/api/cliente/mi-cuenta/comprar-oneclick", { method: "POST", body: JSON.stringify(body) }) as any);
}

describe("POST /api/cliente/mi-cuenta/comprar-oneclick", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sesion = { email: "ana@ejemplo.cl", clienteIds: ["c1"] };
    cliente = { id: "c1", patente: "ABCD12", nonGrato: false };
  });

  it("con sesión dueña de la patente cobra el pack pedido", async () => {
    const res = await pedir({ patente: "abcd12", tipo: "promo_5_lavados" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, estado: "aprobada" });
    expect(cobrar).toHaveBeenCalledWith({ patente: "ABCD12", concepto: "promo_5_lavados", emailSesion: "ana@ejemplo.cl" });
  });

  it("sin sesión no cobra", async () => {
    sesion = null;
    expect((await pedir({ patente: "ABCD12", tipo: "lavado_unico" })).status).toBe(401);
    expect(cobrar).not.toHaveBeenCalled();
  });

  it("una patente de otra cuenta no se cobra", async () => {
    cliente = { id: "c9", patente: "ABCD12", nonGrato: false };
    expect((await pedir({ patente: "ABCD12", tipo: "lavado_unico" })).status).toBe(403);
    cliente = null;
    expect((await pedir({ patente: "ABCD12", tipo: "lavado_unico" })).status).toBe(403);
    expect(cobrar).not.toHaveBeenCalled();
  });

  it("un cliente non grato no puede comprar", async () => {
    cliente = { id: "c1", patente: "ABCD12", nonGrato: true };
    expect((await pedir({ patente: "ABCD12", tipo: "lavado_unico" })).status).toBe(403);
    expect(cobrar).not.toHaveBeenCalled();
  });

  it("solo lavado o packs: un plan u otro producto se rechaza", async () => {
    expect((await pedir({ patente: "ABCD12", tipo: "contratacion" })).status).toBe(400);
    expect((await pedir({ patente: "ABCD12", tipo: "upgrade_pack" })).status).toBe(400);
    expect(cobrar).not.toHaveBeenCalled();
  });

  it("el error de negocio sale tal cual; uno inesperado, con mensaje genérico", async () => {
    cobrar.mockRejectedValueOnce(new ErrorCompraOneclick("Esta patente no tiene una tarjeta guardada activa"));
    const r1 = await pedir({ patente: "ABCD12", tipo: "lavado_unico" });
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).toMatch(/tarjeta guardada/);

    cobrar.mockRejectedValueOnce(new Error("detalle interno de la base"));
    const r2 = await pedir({ patente: "ABCD12", tipo: "lavado_unico" });
    expect(r2.status).toBe(500);
    expect((await r2.json()).error).not.toMatch(/base/);
  });
});
