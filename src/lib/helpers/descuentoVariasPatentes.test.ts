import { describe, expect, it } from "vitest";
import type { Cupon } from "@/types";
import { leerCorreoCuenta } from "@/components/tabs/ventaEmpresa/correoCuenta";
import { cuponDescuentoDePatente, cuponesVigentesDeCliente, detalleCupon, marcarDescuentoUsado, resolverDescuento } from "./cupones";

const descuento = (p: Partial<Cupon> = {}): Cupon => ({
  id: "d1",
  codigo: "ABC234",
  nombreLote: "Cortesía",
  valor: 3000,
  numeroLote: 1,
  totalLote: 1,
  fechaCaducidad: new Date(Date.now() + 30 * 86400000).toISOString(),
  usado: false,
  creadoEn: "2026-12-20T12:00:00Z",
  tipo: "descuento",
  email: "ana@ejemplo.cl",
  ...p,
});

describe("descuento para varias patentes", () => {
  const varias = descuento({ patentesAutorizadas: ["AB1234", "CDEF56"] });

  it("se aplica solo a las de la lista, en el mesón y en la web", () => {
    for (const canal of ["local", "web"] as const) {
      expect(cuponDescuentoDePatente([varias], "AB1234", canal)?.codigo).toBe("ABC234");
      expect(cuponDescuentoDePatente([varias], "CDEF56", canal)?.codigo).toBe("ABC234");
      expect(cuponDescuentoDePatente([varias], "ZZ9999", canal)).toBeUndefined();
    }
  });

  it("con el código, rechaza una patente fuera de la lista", () => {
    expect(resolverDescuento("ABC234", "CDEF56", [varias], []).ok).toBe(true);
    expect(resolverDescuento("ABC234", "ZZ9999", [varias], [])).toEqual({ ok: false, msg: "Este descuento fue asignado a otras patentes" });
  });

  it("es un solo uso: usado por una, ya no sirve para la otra", () => {
    const usado = marcarDescuentoUsado(varias, "AB1234", "Caja", new Date().toISOString());
    expect(cuponDescuentoDePatente([usado], "CDEF56", "local")).toBeUndefined();
    expect(resolverDescuento("ABC234", "CDEF56", [usado], []).ok).toBe(false);
  });

  it("sale en la ficha de las patentes de la lista y no en la de otro auto del mismo correo", () => {
    expect(cuponesVigentesDeCliente([varias], { patente: "CDEF56", email: "", rut: "" })).toHaveLength(1);
    expect(cuponesVigentesDeCliente([varias], { patente: "ZZ9999", email: "ana@ejemplo.cl", rut: "" })).toHaveLength(0);
    expect(detalleCupon(varias)).toContain("Solo patentes AB1234, CDEF56");
  });
});

describe("descuento abierto con correo", () => {
  it("lo usa cualquier patente con el código, pero no se aplica solo", () => {
    const abierto = descuento();
    expect(resolverDescuento("ABC234", "ZZ9999", [abierto], []).ok).toBe(true);
    expect(cuponDescuentoDePatente([abierto], "ZZ9999", "local")).toBeUndefined();
  });
});

describe("leerCorreoCuenta", () => {
  it("normaliza, y deja pasar el vacío", () => {
    expect(leerCorreoCuenta(" Ana@Ejemplo.CL ")).toEqual({ ok: true, email: "ana@ejemplo.cl" });
    expect(leerCorreoCuenta("  ")).toEqual({ ok: true, email: undefined });
  });

  it("rechaza uno mal escrito o de relleno, salvo que venga de la ficha", () => {
    expect(leerCorreoCuenta("ana@ejemplo").ok).toBe(false);
    expect(leerCorreoCuenta("notiene@gmail.com").ok).toBe(false);
    expect(leerCorreoCuenta("notiene@gmail.com", true).ok).toBe(true);
  });
});
