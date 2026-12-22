import { describe, expect, it } from "vitest";
import { correoDeCuenta, cuentaParaNivel, estadoNivel, fichasDeLaCuenta, gastoVentana, inicioVentanaNivel, nivelesPorFicha, nivelPorGasto } from "./niveles";

// Mediodía en Chile para que el día de caja no dependa de la zona del proceso.
const AHORA = new Date("2026-11-26T15:00:00Z");
// Después de la partida en Plata (19-mar-2027), para que se vean los cuatro niveles.
const DESPUES = new Date("2027-04-15T15:00:00Z");
const venta = (precio: number, extra: Record<string, unknown> = {}) => ({
  tipo: "Lavado único",
  precio,
  fecha: "2027-04-10T12:00:00-03:00",
  plan: "",
  ...extra,
});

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
  it("cortes por gasto: cada lavado de los cortes viejos vale $10.000", () => {
    const esperado = { bronce: [0, 49_999], plata: [50_000, 99_999], oro: [100_000, 159_999], platino: [160_000, 500_000] };
    for (const [id, montos] of Object.entries(esperado)) for (const m of montos) expect(nivelPorGasto(m).id, `$${m}`).toBe(id);
  });

  it("ventana de 90 días en hora de Chile, incluido el día 90", () => {
    expect(inicioVentanaNivel(AHORA)).toBe("2026-08-29");
    const ventas = [
      venta(10_000, { fecha: "2026-08-29T12:00:00-04:00" }), // primer día: entra
      venta(7_000, { fecha: "2026-08-28T23:30:00-04:00" }), // un día antes (en UTC ya es 29): no entra
    ];
    expect(gastoVentana(ventas, AHORA)).toBe(10_000);
  });

  it("no suman la tienda, su devolución, los lotes de empresa ni los pagos del Plan Ilimitado", () => {
    const ilimitado = "Plan Ilimitado Mensual";
    expect(cuentaParaNivel(venta(5_000, { tipo: "Venta de productos" }))).toBe(false);
    expect(cuentaParaNivel(venta(-5_000, { tipo: "Reembolso", notas: "Devolución de 1 unidad · efectivo · no le sirvió" }))).toBe(false);
    expect(cuentaParaNivel(venta(90_000, { tipo: "Cupón Venta Empresa" }))).toBe(false);
    expect(cuentaParaNivel(venta(29_990, { tipo: "Renovación (Web)", plan: ilimitado }))).toBe(false);
    expect(cuentaParaNivel(venta(29_990, { tipo: "Renovación automática (Oneclick)", plan: ilimitado }))).toBe(false);
    expect(
      cuentaParaNivel(venta(-29_990, { tipo: "Reembolso", plan: ilimitado, notas: 'Reembolso de "Renovación (Web)" del 2027-04-01 — doble cobro (por Gerencia)' })),
    ).toBe(false);
    // Lo que un cliente con Ilimitado compra aparte sí suma, y su reembolso resta.
    expect(cuentaParaNivel(venta(19_990, { tipo: "Promo 4 Lavados", plan: ilimitado }))).toBe(true);
    expect(cuentaParaNivel(venta(-19_990, { tipo: "Reembolso", plan: ilimitado, notas: 'Reembolso de "Promo 4 Lavados" del 2027-04-01 — x (por Gerencia)' }))).toBe(true);
    // El plan de los demás, los packs y el lavado único suman.
    for (const tipo of ["Renovación automática (Oneclick)", "Promo 5 Tickets VIP", "Lavado único"]) {
      expect(cuentaParaNivel(venta(19_990, { tipo, plan: "Plan X5" })), tipo).toBe(true);
    }
  });

  it("los reembolsos restan, pero el gasto nunca queda bajo cero", () => {
    const reembolso = venta(-10_000, { tipo: "Reembolso", notas: 'Reembolso de "Lavado único" del x' });
    expect(gastoVentana([venta(30_000), reembolso], DESPUES)).toBe(20_000);
    expect(gastoVentana([reembolso], DESPUES)).toBe(0);
  });

  it("estado: lo que falta para subir y el avance", () => {
    const e = estadoNivel([venta(130_000)], DESPUES);
    expect(e).toMatchObject({ gasto: 130_000, faltaParaSubir: 30_000, avance: 0.5 });
    expect(e.nivel.id).toBe("oro");
    expect(e.siguiente?.id).toBe("platino");

    const top = estadoNivel([venta(200_000)], DESPUES);
    expect(top.nivel.id).toBe("platino");
    expect(top).toMatchObject({ siguiente: null, faltaParaSubir: 0, avance: 1 });
  });

  it("todos parten en Plata, y desde el 19-mar-2027 manda el gasto", () => {
    const dia = (d: string) => new Date(`${d}T15:00:00Z`);
    const una = [venta(10_000, { fecha: "2027-03-10T12:00:00-03:00" })];
    const partida = estadoNivel(una, dia("2027-03-18"));
    expect(partida).toMatchObject({ gasto: 10_000, faltaParaSubir: 90_000, avance: 0 });
    expect(partida.nivel.id).toBe("plata");
    expect(partida.siguiente?.id).toBe("oro");
    expect(estadoNivel([], dia("2026-12-22")).nivel.id).toBe("plata");
    expect(estadoNivel(una, dia("2027-03-19"))).toMatchObject({ nivel: { id: "bronce" }, faltaParaSubir: 40_000 });
  });
});

describe("nivelesPorFicha", () => {
  it("da lo mismo que estadoNivel sobre las fichas de la cuenta", () => {
    const clientes = [
      { id: "a", email: "ana@correo.cl" },
      { id: "b", email: "ANA@correo.cl " },
      { id: "c", email: "notiene@gmail.com" },
      { id: "d", email: "notiene@gmail.com" },
      { id: "e" },
    ];
    const ventas = [
      { clienteId: "a", ...venta(60_000) },
      { clienteId: "b", ...venta(50_000) },
      { clienteId: "c", ...venta(30_000) },
      { clienteId: "d", ...venta(70_000) },
      { clienteId: "e", ...venta(80_000, { tipo: "Venta de productos" }) },
      { clienteId: "e", ...venta(90_000, { fecha: "2026-12-01T12:00:00-03:00" }) },
    ];
    const niveles = nivelesPorFicha(clientes, ventas, DESPUES);
    for (const c of clientes) {
      const ids = new Set(fichasDeLaCuenta(c, clientes).map((f) => f.id));
      expect(niveles.get(c.id)).toBe(estadoNivel(ventas.filter((v) => ids.has(v.clienteId)), DESPUES).nivel.id);
    }
    expect(Object.fromEntries(niveles)).toEqual({ a: "oro", b: "oro", c: "bronce", d: "plata", e: "bronce" });
  });

  it("respeta el piso de Plata de la partida", () => {
    expect(nivelesPorFicha([{ id: "a" }], [], new Date("2026-12-22T15:00:00Z")).get("a")).toBe("plata");
  });
});
