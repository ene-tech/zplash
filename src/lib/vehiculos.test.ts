import { describe, expect, it } from "vitest";
import { MARCAS, modelosDe, NO_ESTA, tamanoDeModelo, textoCatalogoVehiculos, VEHICULO_VACIO, vehiculoDesdeUrl } from "./vehiculos";

describe("catálogo de vehículos", () => {
  it("cada modelo tiene tamaño", () => {
    for (const marca of MARCAS) {
      const modelos = modelosDe(marca);
      expect(modelos.length).toBeGreaterThan(0);
      for (const m of modelos) expect(tamanoDeModelo(marca, m), `${marca} ${m}`).not.toBeNull();
    }
  });

  // Los mismos autos que TAMANO_EJEMPLOS nombra en el mesón y el bot.
  it.each([
    ["Suzuki", "Alto", "s"],
    ["Kia", "Picanto", "s"],
    ["Nissan", "Tiida", "m"],
    ["Renault", "Express", "m"],
    ["Chevrolet", "Sail", "m"],
    // SUV y furgones chicos pagan como auto chico (decisión del usuario, 19-dic-2026).
    ["Chevrolet", "Groove", "m"],
    ["Hyundai", "Creta", "m"],
    ["Suzuki", "Jimny", "m"],
    ["Renault", "Kangoo", "m"],
    ["Toyota", "Hilux", "l"],
    ["Toyota", "RAV4", "l"],
    ["Mazda", "CX-5", "l"],
    ["Ford", "F-150", "xl"],
    ["Hyundai", "H1", "xl"],
  ])("%s %s es %s", (marca, modelo, tamano) => {
    expect(tamanoDeModelo(marca, modelo)).toBe(tamano);
  });

  it("el texto para el bot trae cada marca con sus tamaños", () => {
    expect(textoCatalogoVehiculos().split("\n")).toHaveLength(MARCAS.length);
    expect(textoCatalogoVehiculos()).toContain("- Jeep: M = Renegade; L = Compass");
  });

  it("lo que no está en la lista no tiene tamaño", () => {
    expect(tamanoDeModelo("Toyota", "Inventado")).toBeNull();
    expect(tamanoDeModelo(undefined, undefined)).toBeNull();
  });
});

describe("vehiculoDesdeUrl", () => {
  it("el modelo manda sobre el tamaño de la URL", () => {
    expect(vehiculoDesdeUrl({ marca: "Toyota", modelo: "Hilux", tamano: "s" })).toEqual({ marca: "Toyota", modelo: "Hilux", tamano: "l" });
  });
  it("con solo el tamaño queda como no está en la lista", () => {
    expect(vehiculoDesdeUrl({ tamano: "m" })).toEqual({ marca: NO_ESTA, modelo: NO_ESTA, tamano: "m" });
  });
  it("sin nada válido queda vacío", () => {
    expect(vehiculoDesdeUrl({ marca: ["x"], modelo: "Hilux", tamano: null })).toEqual(VEHICULO_VACIO);
  });
});
