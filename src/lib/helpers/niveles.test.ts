import { describe, expect, it } from "vitest";
import { correoDeCuenta, estadoNivel, fichasDeLaCuenta, inicioVentanaNivel, nivelesPorFicha, nivelPorPasadas, pasadasVentana } from "./niveles";

// Mediodía en Chile para que el día de caja no dependa de la zona del proceso.
const AHORA = new Date("2026-11-26T15:00:00Z");
const pasadas = (n: number) => Array.from({ length: n }, () => ({ fecha: "2026-11-20T12:00:00-03:00" }));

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
  it("cortes por pasadas: Bronce hasta 4, Plata 5 a 9, Oro 10 a 15, VIP desde 16", () => {
    const esperado = { bronce: [0, 1, 4], plata: [5, 9], oro: [10, 15], platino: [16, 40] };
    for (const [id, ns] of Object.entries(esperado)) for (const n of ns) expect(nivelPorPasadas(n).id, `${n} pasadas`).toBe(id);
  });

  it("ventana de 90 días en hora de Chile, incluido el día 90", () => {
    expect(inicioVentanaNivel(AHORA)).toBe("2026-08-29");
    const ingresos = [
      { fecha: "2026-08-29T12:00:00-04:00" }, // primer día: entra
      { fecha: "2026-08-28T23:30:00-04:00" }, // un día antes (en UTC ya es 29): no entra
    ];
    expect(pasadasVentana(ingresos, AHORA)).toBe(1);
  });

  it("no cuentan la garantía ni el ingreso de un servicio adicional", () => {
    const [p] = pasadas(1);
    expect(pasadasVentana([p, { ...p, esGarantia: true }, { ...p, citaId: "cita-1" }], AHORA)).toBe(1);
  });

  it("estado: lo que falta para subir y el avance", () => {
    const e = estadoNivel(pasadas(13), AHORA);
    expect(e).toMatchObject({ pasadas: 13, faltaParaSubir: 3, avance: 0.5 });
    expect(e.nivel.id).toBe("oro");
    expect(e.siguiente?.id).toBe("platino");

    const top = estadoNivel(pasadas(20), AHORA);
    expect(top.nivel.id).toBe("platino");
    expect(top).toMatchObject({ siguiente: null, faltaParaSubir: 0, avance: 1 });
  });

  it("todos parten en Plata, y desde el 19-mar-2027 mandan las pasadas", () => {
    const dia = (d: string) => new Date(`${d}T15:00:00Z`);
    const una = [{ fecha: "2027-03-10T12:00:00-03:00" }];
    const partida = estadoNivel(una, dia("2027-03-18"));
    expect(partida).toMatchObject({ pasadas: 1, faltaParaSubir: 9, avance: 0 });
    expect(partida.nivel.id).toBe("plata");
    expect(partida.siguiente?.id).toBe("oro");
    expect(estadoNivel([], dia("2026-12-20")).nivel.id).toBe("plata");
    expect(estadoNivel(una, dia("2027-03-19"))).toMatchObject({ nivel: { id: "bronce" }, faltaParaSubir: 4 });
  });
});

describe("nivelesPorFicha", () => {
  // Después de la partida en Plata, para que se vean los cuatro niveles.
  const DIA = new Date("2027-04-15T15:00:00Z");
  const lavados = (clienteId: string, n: number) =>
    Array.from({ length: n }, () => ({ clienteId, fecha: "2027-04-10T12:00:00-03:00" }));

  it("da lo mismo que estadoNivel sobre las fichas de la cuenta", () => {
    const clientes = [
      { id: "a", email: "ana@correo.cl" },
      { id: "b", email: "ANA@correo.cl " },
      { id: "c", email: "notiene@gmail.com" },
      { id: "d", email: "notiene@gmail.com" },
      { id: "e" },
    ];
    const ingresos = [
      ...lavados("a", 6),
      ...lavados("b", 5),
      ...lavados("c", 3),
      ...lavados("d", 9),
      { clienteId: "e", fecha: "2027-04-10T12:00:00-03:00", esGarantia: true },
      { clienteId: "e", fecha: "2026-12-01T12:00:00-03:00" },
    ];
    const niveles = nivelesPorFicha(clientes, ingresos, DIA);
    for (const c of clientes) {
      const ids = new Set(fichasDeLaCuenta(c, clientes).map((f) => f.id));
      expect(niveles.get(c.id)).toBe(estadoNivel(ingresos.filter((i) => ids.has(i.clienteId)), DIA).nivel.id);
    }
    expect(Object.fromEntries(niveles)).toEqual({ a: "oro", b: "oro", c: "bronce", d: "plata", e: "bronce" });
  });

  it("respeta el piso de Plata de la partida", () => {
    expect(nivelesPorFicha([{ id: "a" }], [], new Date("2026-12-22T15:00:00Z")).get("a")).toBe("plata");
  });
});
