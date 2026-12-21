import { describe, expect, it } from "vitest";
import { ALIAS_MAX, limpiarAlias } from "@/lib/helpers";

describe("limpiarAlias", () => {
  it("deja el alias tal cual si viene bien", () => {
    expect(limpiarAlias("Camioneta de Pedro")).toBe("Camioneta de Pedro");
  });

  it("vacío, solo espacios o algo que no es texto es sin alias", () => {
    expect(limpiarAlias("")).toBeNull();
    expect(limpiarAlias("   ")).toBeNull();
    expect(limpiarAlias(undefined)).toBeNull();
    expect(limpiarAlias(123)).toBeNull();
  });

  it("junta espacios y saca saltos de línea, tabs y < >", () => {
    expect(limpiarAlias("  Hilux \n  ventas\t2 ")).toBe("Hilux ventas 2");
    expect(limpiarAlias("<b>Furgón</b>")).toBe("b Furgón /b");
  });

  it("corta en el máximo sin partir un emoji ni dejar espacio al final", () => {
    const largo = "Camioneta 🚚 de reparto zona sur número uno de la flota";
    const r = limpiarAlias(largo)!;
    expect(Array.from(r).length).toBeLessThanOrEqual(ALIAS_MAX);
    expect(r.endsWith(" ")).toBe(false);
    expect(r).toContain("🚚");
  });
});
