import { describe, expect, it } from "vitest";
import type { Cupon } from "@/types";
import { contextoHorario, costoUsd, descuentoVigente, prometeAviso } from "./agente";

describe("costoUsd", () => {
  it("cobra cada tipo de token a su precio por millón", () => {
    // Opus 5.5: 1M de cada tipo = 4 + 0,2 + 5 + 20.
    expect(costoUsd({ entrada: 1e6, cacheLeida: 1e6, cacheEscrita: 1e6, salida: 1e6 }, "claude-opus-5-5")).toBeCloseTo(29.2);
    expect(costoUsd({ entrada: 0, cacheLeida: 0, cacheEscrita: 0, salida: 1000 }, "claude-haiku-4-5")).toBeCloseTo(0.005);
  });
});

describe("descuentoVigente", () => {
  const ahora = new Date("2026-12-20T15:00:00.000Z");
  const cupon = (extra: Partial<Cupon>) =>
    ({
      id: "1",
      codigo: "ZP-AAAA",
      nombreLote: "Vuelve - sin visitas",
      tipo: "descuento",
      canal: "ambos",
      esPorcentaje: false,
      valor: 3000,
      usado: false,
      patenteAsignada: "ABCD12",
      fechaCaducidad: "2027-01-05T02:59:59.000Z",
      ...extra,
    }) as Cupon;
  const usos = (c: Cupon) => [descuentoVigente([c], "ABCD12", {}, "Plan X5", ahora)].flat().join("\n");

  it("el de una campaña sirve para el lavado en el local, con el precio ya rebajado", () => {
    const texto = usos(cupon({ nombreLote: "Campaña" }));
    expect(texto).toContain("Lavado Full Túnel: queda en $6.990 (normal $9.990)");
    expect(texto).toContain("válido hasta el 04-01-2027 (incluido)");
    expect(texto).toContain("Plan X5");
    expect(texto).not.toContain("sin aspirado");
  });

  it("el del rellamado es solo para el Lavado Full Túnel, no para el plan", () => {
    // Pedido del dueño, 22-dic-2026 (ver esCuponSoloLavado).
    const texto = usos(cupon({}));
    expect(texto).toContain("Lavado Full Túnel: queda en $6.990 (normal $9.990)");
    expect(texto).not.toContain("Plan X5");
  });

  it("el de primera vez sirve también para el exterior sin aspirado", () => {
    expect(usos(cupon({ nombreLote: "WhatsApp - Primera vez", valor: 2000 }))).toContain("sin aspirado autoservicio: queda en");
  });

  it("el del primer mes del Plan X3 no se ofrece para un lavado", () => {
    const texto = usos(cupon({ nombreLote: "Primer mes Plan X3" }));
    expect(texto).toContain("Plan X3");
    expect(texto).not.toContain("Full Túnel");
  });

  it("uno usado, vencido o de otra patente no existe", () => {
    expect(usos(cupon({ usado: true }))).toBe("ninguno");
    expect(usos(cupon({ fechaCaducidad: "2026-12-01T00:00:00.000Z" }))).toBe("ninguno");
    expect(usos(cupon({ patenteAsignada: "ZZZZ99" }))).toBe("ninguno");
  });
});

describe("contextoHorario", () => {
  it("un feriado en día de semana corre con el horario de festivos", () => {
    expect(contextoHorario("2026-12-08", ["2026-12-08"])).toContain("Hoy es feriado: corre el horario de sábado, domingo y festivos");
    expect(contextoHorario("2026-12-09", ["2026-12-08"])).toBe("Hoy corre el horario de lunes a viernes.");
  });

  it("anuncia solo los feriados de las próximas tres semanas", () => {
    const texto = contextoHorario("2026-12-21", ["2026-12-25", "2027-01-01", "2027-03-26"]);
    expect(texto).toContain("viernes, 25 de diciembre; viernes, 1 de enero");
    expect(texto).not.toContain("marzo");
  });
});

describe("prometeAviso", () => {
  it.each([
    "Ya le avisé al equipo y le responderán por este mismo chat.",
    "Ya le aviso al equipo.",
    "El equipo ya tiene su caso.",
    "Entiendo su molestia. Ya le pasé su caso al equipo para que lo revise.",
    "El equipo le responderá por este mismo chat.",
  ])("sí: %s", (t) => expect(prometeAviso(t)).toBe(true));

  it.each([
    "Vale $9.990. Lavamos toda la parte exterior.",
    "Pase por caja con su patente, el equipo le muestra el código QR.",
    "Le envío el link de pago: https://zplash.cl/pagar",
  ])("no: %s", (t) => expect(prometeAviso(t)).toBe(false));
});
