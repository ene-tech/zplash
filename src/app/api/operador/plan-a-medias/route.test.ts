import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const tieneModulo = vi.hoisted(() => vi.fn());
const buscar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session", () => ({ tieneModulo }));
vi.mock("@/lib/dataAccess/planAMedias", () => ({ buscarPlanAMedias: buscar }));

const pedir = (patente: string) => GET(new NextRequest(`https://admin.zplash.cl/api/operador/plan-a-medias?patente=${patente}`));

beforeEach(() => vi.resetAllMocks());

describe("GET /api/operador/plan-a-medias", () => {
  it("sin el módulo operador responde 401 y no consulta nada", async () => {
    tieneModulo.mockResolvedValue(false);
    expect((await pedir("CZTF29")).status).toBe(401);
    expect(tieneModulo).toHaveBeenCalledWith("operador");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("busca con la patente normalizada", async () => {
    tieneModulo.mockResolvedValue(true);
    const plan = { motivo: "sin_terminar", plan: "Plan X5", fecha: "x" };
    buscar.mockResolvedValue(plan);
    expect(await (await pedir("cz-tf29")).json()).toEqual({ plan });
    expect(buscar).toHaveBeenCalledWith("CZTF29");
  });
});
