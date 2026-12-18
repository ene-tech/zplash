import { describe, expect, it } from "vitest";
import { datosFaltantesSorteo } from "./datosCompletos";

describe("datosFaltantesSorteo", () => {
  it("ficha con nombre, correo y celular buenos no le falta nada", () => {
    expect(datosFaltantesSorteo({ nombre: "Ana Pérez", email: "ana.perez@gmail.com", telefono: "+56912345678" })).toEqual([]);
  });

  it("acepta el celular sin formato", () => {
    expect(datosFaltantesSorteo({ nombre: "Ana", email: "ana.perez@gmail.com", telefono: "912345678" })).toEqual([]);
  });

  it("detecta lo que falta", () => {
    expect(datosFaltantesSorteo({ nombre: "", email: null, telefono: "+569" })).toEqual(["nombre", "correo", "celular"]);
    expect(datosFaltantesSorteo({ nombre: "Ana", email: "sin-arroba", telefono: "+56912345678" })).toEqual(["correo"]);
  });
});
