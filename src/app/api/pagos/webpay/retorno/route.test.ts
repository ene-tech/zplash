import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// Lo que se fija acá: recargar la página de retorno de un pago ya procesado
// responde con lo guardado y no vuelve a llamar a commit() (que falla con un
// token ya confirmado y mostraba "error" sobre un pago aprobado).

let previo: { buyOrder: string; estado: string; tipo: string }[] = [];
vi.mock("@/db", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: () => {
          // 1º la fila del pago (termina en .limit), 2º los ítems (se await-ea directo).
          const items = Promise.resolve([]);
          return Object.assign(items, { limit: () => Promise.resolve(previo) });
        },
      }),
    }),
  }),
}));
const commit = vi.fn();
vi.mock("@/lib/transbank", () => ({ webpayTransaction: () => ({ commit: (t: string) => commit(t) }) }));
const aplicarRetornoWebpay = vi.fn(() => Promise.resolve({ tipo: "ok" }));
let sinConfirmar: string | null = null;
vi.mock("@/lib/pagos", () => ({
  aplicarRetornoWebpay: () => aplicarRetornoWebpay(),
  TIPOS_PROMO_CUENTA: new Set<string>(),
  conUpgradeSinRepetir: async (_b: string, confirmar: () => unknown) => {
    if (sinConfirmar === "falla") throw new Error("sin base");
    // Como en la realidad: ya la resolvió el otro retorno.
    if (sinConfirmar === "ya_resuelta") previo = [{ ...previo[0], estado: "aprobada" }];
    return sinConfirmar ? { sinConfirmar } : { confirmado: await confirmar() };
  },
}));

import { GET } from "./route";

const retorno = (token: string) =>
  ({ nextUrl: new URL(`https://zplash.cl/api/pagos/webpay/retorno?token_ws=${token}`) }) as unknown as NextRequest;

describe("GET /api/pagos/webpay/retorno", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sinConfirmar = null;
  });

  it("pago ya aprobado (recarga): redirige a ok sin volver a confirmar con Transbank", async () => {
    previo = [{ buyOrder: "wp1", estado: "aprobada", tipo: "renovacion" }];
    const res = await GET(retorno("tok1"));
    expect(commit).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toContain("estado=ok");
  });

  it("pago en curso: confirma con Transbank y lo aplica", async () => {
    previo = [{ buyOrder: "wp1", estado: "iniciada", tipo: "renovacion" }];
    commit.mockResolvedValue({ buy_order: "wp1", response_code: 0, amount: 19990 });
    const res = await GET(retorno("tok1"));
    expect(commit).toHaveBeenCalledWith("tok1");
    expect(aplicarRetornoWebpay).toHaveBeenCalled();
    expect(res.headers.get("location")).toContain("estado=ok");
  });

  it("upgrade que el lavado ya tiene (dos pagos a la vez): no confirma, así Transbank no cobra", async () => {
    previo = [{ buyOrder: "wp2", estado: "iniciada", tipo: "upgrade_pack" }];
    sinConfirmar = "repetido";
    const res = await GET(retorno("tok2"));
    expect(commit).not.toHaveBeenCalled();
    expect(aplicarRetornoWebpay).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toContain("estado=upgrade_repetido");
    expect(res.headers.get("location")).toContain("origen=cuenta");
  });

  it("no se sabe si el repetido se cobró, o no se pudo revisar: no dice ni que sí ni que no", async () => {
    previo = [{ buyOrder: "wp2", estado: "iniciada", tipo: "upgrade_pack" }];
    for (const caso of ["en_revision", "falla"]) {
      sinConfirmar = caso;
      expect((await GET(retorno("tok2"))).headers.get("location")).toContain("estado=en_revision");
    }
    expect(commit).not.toHaveBeenCalled();
  });

  it("el retorno llegó dos veces: el segundo responde con lo que guardó el primero", async () => {
    previo = [{ buyOrder: "wp2", estado: "iniciada", tipo: "upgrade_pack" }];
    sinConfirmar = "ya_resuelta";
    expect((await GET(retorno("tok2"))).headers.get("location")).toContain("estado=ok");
    expect(commit).not.toHaveBeenCalled();
  });
});
