import { describe, expect, it } from "vitest";
import { estadoNivel, gastoLavadoVentana, inicioVentanaNivel, nivelPorGasto } from "./niveles";

// Mediodía en Chile para que el día de caja no dependa de la zona del proceso.
const AHORA = new Date("2026-11-26T15:00:00Z");
const v = (fecha: string, precio: number, tipo = "Lavado único") => ({ fecha, precio, tipo });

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
    expect(nivelPorGasto(60_000).id).toBe("rubi");
  });

  it("ventana de 90 días en hora de Chile, incluido el día 90", () => {
    expect(inicioVentanaNivel(AHORA)).toBe("2026-08-29");
    const ventas = [
      v("2026-08-29T12:00:00-04:00", 9_990), // primer día: entra
      v("2026-08-28T23:30:00-04:00", 9_990), // un día antes (en UTC ya es 29): no entra
    ];
    expect(gastoLavadoVentana(ventas, AHORA)).toBe(9_990);
  });

  it("no suma tienda ni ventas a empresas; los reembolsos restan sin bajar de cero", () => {
    const ventas = [
      v("2026-11-20T12:00:00-03:00", 19_990, "Renovación automática (Oneclick)"),
      v("2026-11-20T12:00:00-03:00", 25_000, "Venta de productos"),
      v("2026-11-20T12:00:00-03:00", 99_900, "Cupón Venta Empresa"),
      v("2026-11-21T12:00:00-03:00", -9_990, "Reembolso"),
    ];
    expect(gastoLavadoVentana(ventas, AHORA)).toBe(10_000);
    expect(gastoLavadoVentana([v("2026-11-21T12:00:00-03:00", -9_990, "Reembolso")], AHORA)).toBe(0);
  });

  it("estado: lo que falta para subir y el avance", () => {
    const e = estadoNivel([v("2026-11-20T12:00:00-03:00", 29_970)], AHORA);
    expect(e.nivel.id).toBe("oro");
    expect(e.siguiente?.id).toBe("platino");
    expect(e.faltaParaSubir).toBe(10_030);
    expect(e.avance).toBeCloseTo(0.4985, 3);

    const top = estadoNivel([v("2026-11-20T12:00:00-03:00", 80_000)], AHORA);
    expect(top.nivel.id).toBe("rubi");
    expect(top.siguiente).toBeNull();
    expect(top.faltaParaSubir).toBe(0);
  });
});
