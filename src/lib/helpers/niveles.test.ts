import { describe, expect, it } from "vitest";
import { correoDeCuenta, estadoNivel, fichasDeLaCuenta, gastoVentana, inicioVentanaNivel, lavadosParaSubir, nivelPorGasto } from "./niveles";

// Mediodía en Chile para que el día de caja no dependa de la zona del proceso.
const AHORA = new Date("2026-11-26T15:00:00Z");
const v = (fecha: string, precio: number, tipo = "Lavado único") => ({ fecha, precio, tipo });

describe("fichasDeLaCuenta", () => {
  const a = { id: "a", patente: "AAAA11", email: "Ana@correo.cl " };
  const b = { id: "b", patente: "BBBB22", email: "ana@correo.cl" };
  const otra = { id: "c", patente: "CCCC33", email: "otra@correo.cl" };
  const sinCorreo = { id: "d", patente: "DDDD44", email: "" };
  const sinCorreo2 = { id: "e", patente: "EEEE55" };

  it("junta las patentes del mismo correo, sin importar mayúsculas ni espacios", () => {
    expect(fichasDeLaCuenta(b, [a, b, otra, sinCorreo]).map((f) => f.id)).toEqual(["b", "a"]);
  });

  it("sin correo la ficha va sola, no con las demás sin correo", () => {
    expect(fichasDeLaCuenta(sinCorreo, [a, sinCorreo, sinCorreo2])).toEqual([sinCorreo]);
  });

  it("un correo de relleno no junta a los autos que lo comparten", () => {
    const r1 = { id: "r1", patente: "FFFF66", email: "notiene@gmail.com" };
    const r2 = { id: "r2", patente: "GGGG77", email: "notiene@gmail.com" };
    expect(fichasDeLaCuenta(r1, [r1, r2])).toEqual([r1]);
    for (const e of ["", null, "noquisodar@correo.cl", "xxx@hotmail.com", "XXXXXXX@gmail.com"]) expect(correoDeCuenta(e)).toBeNull();
    expect(correoDeCuenta(" Ana@Correo.cl ")).toBe("ana@correo.cl");
    for (const e of ["xxxana@correo.cl", "j@empresa.cl"]) expect(correoDeCuenta(e)).toBe(e);
  });

  it("un correo real con una de esas palabras en el medio no es de relleno", () => {
    expect(correoDeCuenta("damianocorreo@gmail.com")).toBe("damianocorreo@gmail.com");
    expect(correoDeCuenta("Sin.Correo@gmail.com")).toBeNull();
  });

  it("la ficha sin auto creada en la tienda suma a la misma cuenta", () => {
    const tienda = { id: "t", patente: "", email: "ana@correo.cl" };
    expect(fichasDeLaCuenta(a, [a, b, tienda]).map((f) => f.id)).toEqual(["a", "b", "t"]);
  });
});

describe("niveles", () => {
  it("cortes en los saltos de precio", () => {
    expect(nivelPorGasto(0).id).toBe("bronce");
    expect(nivelPorGasto(9_990).id).toBe("bronce");
    expect(nivelPorGasto(10_000).id).toBe("plata");
    expect(nivelPorGasto(19_980).id).toBe("plata");
    expect(nivelPorGasto(20_000).id).toBe("oro");
    expect(nivelPorGasto(39_999).id).toBe("oro");
    expect(nivelPorGasto(40_000).id).toBe("platino");
    expect(nivelPorGasto(59_970).id).toBe("platino");
    expect(nivelPorGasto(60_000).id).toBe("platino");
  });

  it("ventana de 90 días en hora de Chile, incluido el día 90", () => {
    expect(inicioVentanaNivel(AHORA)).toBe("2026-08-29");
    const ventas = [
      v("2026-08-29T12:00:00-04:00", 9_990), // primer día: entra
      v("2026-08-28T23:30:00-04:00", 9_990), // un día antes (en UTC ya es 29): no entra
    ];
    expect(gastoVentana(ventas, AHORA)).toBe(9_990);
  });

  it("suma la tienda y los packs de la web, no las ventas a empresas; los reembolsos restan sin bajar de cero", () => {
    const ventas = [
      v("2026-11-20T12:00:00-03:00", 19_990, "Renovación automática (Oneclick)"),
      v("2026-11-20T12:00:00-03:00", 25_000, "Venta de productos"),
      v("2026-11-20T12:00:00-03:00", 79_990, "10 Tickets (Web)"),
      v("2026-11-20T12:00:00-03:00", 99_900, "Cupón Venta Empresa"),
      v("2026-11-21T12:00:00-03:00", -9_990, "Reembolso"),
    ];
    expect(gastoVentana(ventas, AHORA)).toBe(114_990);
    expect(gastoVentana([v("2026-11-21T12:00:00-03:00", -9_990, "Reembolso")], AHORA)).toBe(0);
  });

  it("lo que falta, en lavados", () => {
    expect(lavadosParaSubir(10_030, 9_990)).toBe(2);
    expect(lavadosParaSubir(9_990, 9_990)).toBe(1);
    expect(lavadosParaSubir(5_000, 9_990)).toBe(1);
    expect(lavadosParaSubir(5_000, 0)).toBe(0);
  });

  it("estado: lo que falta para subir y el avance", () => {
    const e = estadoNivel([v("2026-11-20T12:00:00-03:00", 29_970)], AHORA);
    expect(e.nivel.id).toBe("oro");
    expect(e.siguiente?.id).toBe("platino");
    expect(e.faltaParaSubir).toBe(10_030);
    expect(e.avance).toBeCloseTo(0.4985, 3);

    const top = estadoNivel([v("2026-11-20T12:00:00-03:00", 80_000)], AHORA);
    expect(top.nivel.id).toBe("platino");
    expect(top.siguiente).toBeNull();
    expect(top.faltaParaSubir).toBe(0);
  });
});
