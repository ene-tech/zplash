import { describe, expect, it } from "vitest";
import type { Ingreso } from "@/types";
import { pasadaParaCliente, pasadasDeLaCuenta } from "./ingresos";

const ingreso = (extra: Partial<Ingreso> = {}): Ingreso => ({
  id: "i1",
  clienteId: "c1",
  patente: "ABCD12",
  nombre: "Cliente",
  fecha: "2026-12-20T15:00:00.000Z",
  planEstadoAlIngreso: "ok",
  ...extra,
});

describe("pasadaParaCliente", () => {
  it("con plan vigente dice que va incluido en el plan", () => {
    expect(pasadaParaCliente(ingreso())).toEqual({ fecha: "2026-12-20T15:00:00.000Z", patente: "ABCD12", como: "Incluido en tu plan", ticket: null });
    expect(pasadaParaCliente(ingreso({ planEstadoAlIngreso: "warn" })).como).toBe("Incluido en tu plan");
  });

  it("sin plan es un lavado único", () => {
    expect(pasadaParaCliente(ingreso({ planEstadoAlIngreso: "bad" })).como).toBe("Lavado único");
  });

  it("con ticket muestra el código", () => {
    expect(pasadaParaCliente(ingreso({ planEstadoAlIngreso: "bad", viaCupon: true, cuponCodigo: "VALE-123" }))).toMatchObject({ como: "Con ticket", ticket: "VALE-123" });
  });

  it("garantía gana a todo lo demás", () => {
    expect(pasadaParaCliente(ingreso({ esGarantia: true, viaCupon: true, glosa: "Servicio de Detailing" })).como).toBe("Garantía");
  });

  it("las glosas del sistema se traducen y las notas del mesón no salen", () => {
    expect(pasadaParaCliente(ingreso({ glosa: "Lavado pagado online", planEstadoAlIngreso: "bad" })).como).toBe("Lavado pagado online");
    expect(pasadaParaCliente(ingreso({ glosa: "Servicio de Detailing" })).como).toBe("Detailing");
    const nota = pasadaParaCliente(ingreso({ glosa: "Pasada del 24-oct con caja cerrada, cargada a mano el 25-oct", planEstadoAlIngreso: "bad" }));
    expect(nota.como).toBe("Lavado único");
    expect(JSON.stringify(nota)).not.toContain("caja cerrada");
  });

  it("una pasada atada a una cita de detailing dice Detailing", () => {
    expect(pasadaParaCliente(ingreso({ citaId: "cita-1" })).como).toBe("Detailing");
  });
});

describe("pasadasDeLaCuenta", () => {
  it("ordena de la más nueva a la más vieja y corta en el límite", () => {
    const lista = pasadasDeLaCuenta(
      [
        ingreso({ id: "a", fecha: "2026-12-01T12:00:00.000Z" }),
        ingreso({ id: "b", fecha: "2026-12-15T12:00:00.000Z" }),
        ingreso({ id: "c", fecha: "2026-12-10T12:00:00.000Z" }),
      ],
      2
    );
    expect(lista.map((p) => p.fecha)).toEqual(["2026-12-15T12:00:00.000Z", "2026-12-10T12:00:00.000Z"]);
  });
});
