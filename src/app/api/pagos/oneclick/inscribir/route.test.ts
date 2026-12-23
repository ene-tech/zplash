import { beforeEach, describe, expect, it, vi } from "vitest";

// Lo que se fija acá: este endpoint es público (pide solo la patente, que va
// pintada en el auto). La compra de tickets "guardando la tarjeta" nunca puede
// tocar una tarjeta que ya existe: ni reemplazarla ni volverla "solo compras"
// (eso le apagaría la renovación al dueño). Con tarjeta viva, /pagar paga por
// Webpay. Y la compra no contrata plan: no escribe `plan`.

let filaExistente: Record<string, unknown> | undefined;
let filasPrecios: Record<string, unknown>[] = [];
const escrituras: Record<string, unknown>[] = [];
const fakeDb = {
  select: () => ({
    from: (tabla: { _nombre?: string }) => {
      if (tabla?._nombre === "precios") return Promise.resolve(filasPrecios);
      return { where: () => ({ limit: () => Promise.resolve(filaExistente ? [filaExistente] : []) }) };
    },
  }),
  update: () => ({
    set: (v: Record<string, unknown>) => {
      escrituras.push(v);
      return { where: () => Promise.resolve() };
    },
  }),
  insert: () => ({
    values: (v: Record<string, unknown>) => {
      escrituras.push(v);
      return Promise.resolve();
    },
  }),
};
vi.mock("@/db", () => ({ getDb: () => fakeDb }));
vi.mock("@/db/schema", () => ({
  perfiles: { _nombre: "perfiles" },
  precios: { _nombre: "precios" },
  suscripcionesOneclick: { _nombre: "suscripciones", patente: "patente", id: "id" },
}));
vi.mock("drizzle-orm", () => ({ eq: () => ({}) }));
vi.mock("@/lib/dataAccess/clientes", () => ({ buscarClientePorPatente: () => Promise.resolve({ nonGrato: false }) }));
vi.mock("@/lib/pagos/telefonoCompra", () => ({ telefonoDeCompra: () => Promise.resolve({ telefono: null }) }));
vi.mock("@/lib/rateLimit", () => ({ clienteIp: () => "1.1.1.1", rateLimited: () => Promise.resolve(false) }));
vi.mock("@/lib/pagos/cobrarLavadoOneclick", () => ({
  esConceptoCompraOneclick: (v: unknown) => v === "lavado_unico" || v === "promo_2_lavados" || v === "promo_5_lavados",
}));
const start = vi.fn((..._a: unknown[]) => Promise.resolve({ token: "tok1", url_webpay: "https://tbk/inscribir" }));
vi.mock("@/lib/transbank", () => ({ oneclickInscription: () => ({ start: (...a: unknown[]) => start(...a) }) }));

import { POST } from "./route";

function pedir(body: Record<string, unknown>) {
  const req = new Request("https://zplash.cl/api/pagos/oneclick/inscribir", { method: "POST", body: JSON.stringify(body) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return POST(Object.assign(req, { nextUrl: new URL(req.url) }) as any);
}

const base = { patente: "ABCD12", email: "ana@ejemplo.cl" };

describe("POST /api/pagos/oneclick/inscribir con compra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    escrituras.length = 0;
    filaExistente = undefined;
    filasPrecios = [{ plan: "Promo 4 Lavados", normal: 19990, promo: 0 }];
  });

  it("patente sin tarjeta: inscribe sin plan, deja la compra pendiente y no contrata nada", async () => {
    const res = await pedir({ ...base, compra: "promo_5_lavados" });

    expect(res.status).toBe(200);
    expect(start).toHaveBeenCalled();
    expect(escrituras).toEqual([
      expect.objectContaining({ estado: "pendiente_solo_tarjeta", compraPendiente: "promo_5_lavados", plan: null }),
    ]);
  });

  it("patente con tarjeta viva: no toca la tarjeta y pide pagar por Webpay", async () => {
    filaExistente = { id: "s1", patente: "ABCD12", estado: "activa", tbkUser: "tbk-del-dueno", plan: null };

    const res = await pedir({ ...base, compra: "promo_5_lavados" });

    expect(res.status).toBe(409);
    expect((await res.json()).usarWebpay).toBe(true);
    expect(start).not.toHaveBeenCalled();
    expect(escrituras).toEqual([]);
  });

  it("un pack apagado ($0) no manda a Transbank", async () => {
    filasPrecios = [];
    const res = await pedir({ ...base, compra: "promo_2_lavados" });

    expect(res.status).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });

  it("compra mezclada con plan o con solo guardar, o un producto inventado: rechazada", async () => {
    expect((await pedir({ ...base, compra: "lavado_unico", plan: "Plan X3" })).status).toBe(400);
    expect((await pedir({ ...base, compra: "lavado_unico", soloGuardar: true })).status).toBe(400);
    expect((await pedir({ ...base, compra: "plan_x5" })).status).toBe(400);
    expect(start).not.toHaveBeenCalled();
  });
});
