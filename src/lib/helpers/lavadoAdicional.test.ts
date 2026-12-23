import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ingreso } from "@/types";
import { fmtCaducidad } from "./fechas";
import { ofertaLavadoAdicional } from "./lavadoAdicional";
import { PLAN_X5, PRECIO_LAVADO_ADICIONAL } from "./precios";

const cliente = {
  id: "c1",
  plan: PLAN_X5,
  ilimitadoHasta: null,
  fechaContratacion: "2026-12-05T15:00:00.000Z",
  vencimiento: "2027-01-05T15:00:00.000Z",
};
const pasadas = (n: number, extra: Partial<Ingreso> = {}): Ingreso[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `i${i}`,
    clienteId: "c1",
    patente: "ABCD12",
    nombre: "Cliente",
    fecha: `2026-12-${String(10 + i).padStart(2, "0")}T15:00:00.000Z`,
    planEstadoAlIngreso: "ok",
    ...extra,
  }));

describe("ofertaLavadoAdicional", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T15:00:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("aparece al usar los 5 lavados, hasta el último día del período", () => {
    const o = ofertaLavadoAdicional(cliente, pasadas(5), {});
    expect(o?.precio).toBe(PRECIO_LAVADO_ADICIONAL);
    expect(fmtCaducidad(o!.vence)).toBe("04-01-2027");
  });

  it("no aparece si le quedan lavados", () => {
    expect(ofertaLavadoAdicional(cliente, pasadas(4), {})).toBeNull();
  });

  it("los lavados con ticket no cuentan como del plan", () => {
    expect(ofertaLavadoAdicional(cliente, pasadas(5, { viaCupon: true }), {})).toBeNull();
  });

  it("no aparece con el plan vencido ni sin tope", () => {
    expect(ofertaLavadoAdicional({ ...cliente, vencimiento: "2026-12-20T15:00:00.000Z" }, pasadas(5), {})).toBeNull();
    expect(ofertaLavadoAdicional({ ...cliente, plan: "" }, pasadas(5), {})).toBeNull();
  });

  it("usa el precio de Configuración", () => {
    expect(ofertaLavadoAdicional(cliente, pasadas(5), { "Lavado adicional (con plan vigente)": { normal: 4990, promo: 0 } })?.precio).toBe(4990);
  });
});
