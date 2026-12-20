import { describe, expect, it } from "vitest";
import type { AppData } from "@/types";
import { soloLoDeSusModulos } from "./datosPorPerfil";

const datos = {
  clientes: [{ id: "c1" }],
  cartolaMovimientos: [{ id: "b1" }],
  reglasConciliacion: [{ id: "r1" }],
  cierresCaja: [{ id: "2026-12-01" }],
  proveedores: [{ id: "p1" }],
  contratosFuncionario: [{ id: "ana" }, { id: "beto" }],
  marcasAsistencia: [
    { id: "m1", perfilId: "ana" },
    { id: "m2", perfilId: "beto" },
  ],
} as unknown as Partial<AppData>;

describe("soloLoDeSusModulos", () => {
  it("al mesón no le llegan cartola, cierres, proveedores ni el contrato de otro", () => {
    const r = soloLoDeSusModulos(datos, { id: "ana", modulos: ["operador", "servicios", "funcionario", "pos"] });
    expect(r.clientes).toHaveLength(1);
    // Vacías y no ausentes: tienen que pisar lo del perfil anterior.
    expect(r.cartolaMovimientos).toEqual([]);
    expect(r.reglasConciliacion).toEqual([]);
    expect(r.cierresCaja).toEqual([]);
    expect(r.proveedores).toEqual([]);
    expect(r.contratosFuncionario).toEqual([{ id: "ana" }]);
    expect(r.marcasAsistencia).toEqual([{ id: "m1", perfilId: "ana" }]);
  });

  it("quien administra sigue viendo todo", () => {
    expect(soloLoDeSusModulos(datos, { id: "jefa", modulos: ["contabilidad", "perfiles"] })).toEqual(datos);
  });

  it("el arqueo ve los cierres sin ver la cartola del banco", () => {
    const r = soloLoDeSusModulos(datos, { id: "ana", modulos: ["arqueo"] });
    expect(r.cierresCaja).toHaveLength(1);
    expect(r.cartolaMovimientos).toEqual([]);
  });
});
