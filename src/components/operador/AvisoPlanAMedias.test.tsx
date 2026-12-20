import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanAMedias } from "@/lib/helpers/planAMedias";
import AvisoPlanAMedias from "./AvisoPlanAMedias";
import OperadorFoundOfertas from "./OperadorFoundOfertas";

vi.mock("@/context/AppContext", () => ({ useAppData: () => ({ guardando: false }) }));

const aMedias = (extra: Partial<PlanAMedias> = {}): PlanAMedias => ({
  motivo: "sin_terminar",
  plan: "Plan X5",
  fecha: "2026-12-10T15:00:00.000Z",
  ...extra,
});
const aviso = (a: PlanAMedias) =>
  renderToStaticMarkup(<AvisoPlanAMedias aMedias={a} patente="CZTF29" precio={{ primerCobro: 9990, mensual: 19990 }} />);

describe("AvisoPlanAMedias", () => {
  it("dice qué pasó y deja el QR del plan que el cliente eligió", () => {
    const html = aviso(aMedias({ plan: "Plan X3" }));
    expect(html).toContain("Su Plan X3 quedó a medio camino");
    expect(html).toContain("Plan X3 con cobro automático");
    expect(html).toContain("Mostrar QR para pagar con tarjeta");
  });

  it("cobro rechazado y tarjeta que no resultó tienen su propio texto", () => {
    expect(aviso(aMedias({ motivo: "cobro_rechazado" }))).toContain("No se pudo cobrar su Plan X5");
    expect(aviso(aMedias({ motivo: "no_resulto" }))).toContain("no resultó");
  });
});

describe("OperadorFoundOfertas — con un plan a medias", () => {
  const ofertas = (planAMedias: PlanAMedias | null) => {
    const props = {
      c: { id: "c1", nombre: "MARCOS", patente: "CZTF29", creadoEn: "2026-01-01T00:00:00.000Z" },
      planVigente: false,
      precioLavadoUnicoFinal: 9990,
      precioQrTarjeta: { primerCobro: 19990, mensual: 19990 },
      precioQrX3: { primerCobro: 14990, mensual: 14990 },
      planAMedias,
    };
    return renderToStaticMarkup(<OperadorFoundOfertas {...(props as unknown as Parameters<typeof OperadorFoundOfertas>[0])} />);
  };

  it("no repite en la lista el QR del plan que ya va en el aviso", () => {
    const sin = ofertas(null);
    expect(sin).toContain("Plan X5 con cobro automático");
    expect(sin).toContain("Plan X3 con cobro automático");
    const con = ofertas(aMedias());
    expect(con).not.toContain("Plan X5 con cobro automático");
    expect(con).toContain("Plan X3 con cobro automático");
  });
});
