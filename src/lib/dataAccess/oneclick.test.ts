import { beforeEach, describe, expect, it, vi } from "vitest";
import { INSCRIPCION_FALLIDA } from "@/lib/helpers";

let fila: Record<string, unknown> = {};
const escrito = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/transbank", () => ({ oneclickInscription: vi.fn() }));
vi.mock("./auditoria", () => ({ insertAuditoria: async () => {} }));
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([fila]) }) }) }),
    update: () => ({ set: (v: Record<string, unknown>) => (escrito(v), { where: () => Promise.resolve() }) }),
  }),
}));

import { reactivarSuscripcionOneclick } from "./oneclick";

describe("reactivarSuscripcionOneclick", () => {
  beforeEach(() => vi.clearAllMocks());

  it("borra la marca de la inscripción que falló: ya volvió al plan", async () => {
    fila = { id: "s1", patente: "AB1234", estado: "suspendida", tokenInscripcion: INSCRIPCION_FALLIDA.plan };
    await reactivarSuscripcionOneclick("s1", "Marta");
    expect(escrito).toHaveBeenCalledWith(expect.objectContaining({ estado: "activa", tokenInscripcion: null }));
  });

  it("no toca un token en vuelo", async () => {
    fila = { id: "s1", patente: "AB1234", estado: "suspendida", tokenInscripcion: "tok" };
    await reactivarSuscripcionOneclick("s1", "Marta");
    expect(escrito.mock.calls[0][0]).not.toHaveProperty("tokenInscripcion");
  });
});
