import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/serverActions", () => ({}));

import { idsSinCambioDeStock } from "./inventario";

describe("idsSinCambioDeStock", () => {
  const previos = [
    { id: "a", stock: 10, precio: 1 },
    { id: "b", stock: 5, precio: 1 },
  ];

  it("cambiar el precio no cuenta como tocar el stock; corregirlo y crear, sí", () => {
    const cambiados = [
      { id: "a", stock: 10, precio: 2 },
      { id: "b", stock: 8, precio: 1 },
      { id: "nuevo", stock: 3, precio: 1 },
    ];
    expect(idsSinCambioDeStock(previos, cambiados)).toEqual(["a"]);
  });
});
