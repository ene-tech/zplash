import { describe, expect, it } from "vitest";
import { calzaBusqueda } from "./buscarEnLista";

describe("calzaBusqueda", () => {
  it("ignora mayúsculas y tildes", () => {
    expect(calzaBusqueda("Categoría de Gestión", "gestion")).toBe(true);
    expect(calzaBusqueda("Peñalolén", "PENALOLEN")).toBe(true);
  });
  it("acepta las palabras en cualquier orden, pero todas tienen que estar", () => {
    expect(calzaBusqueda("Transportes del Sur SpA", "sur trans")).toBe(true);
    expect(calzaBusqueda("Transportes del Sur SpA", "sur norte")).toBe(false);
  });
  it("encuentra un RUT con o sin puntos y guion", () => {
    expect(calzaBusqueda("Acme · 76.123.456-7", "761234567")).toBe(true);
    expect(calzaBusqueda("Acme · 76.123.456-7", "76.123")).toBe(true);
  });
  it("no junta letras de palabras distintas", () => {
    expect(calzaBusqueda("Con plan", "npl")).toBe(false);
  });
  it("sin texto calza todo, y los símbolos sueltos se buscan tal cual", () => {
    expect(calzaBusqueda("Boleta", "  ")).toBe(true);
    expect(calzaBusqueda("Porcentaje (%)", "%")).toBe(true);
    expect(calzaBusqueda("Boleta", "%")).toBe(false);
  });
});
