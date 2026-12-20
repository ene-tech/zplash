import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { DbOrTx } from "@/db";
import { config, precios, preciosTamano, servicios } from "@/db/schema";
import { conjuntoParaAgendar } from "./agendaWeb";

// Catálogo de mentira: responde cada consulta de servicioParaAgendar en orden
// (servicio, precio plano, precio por tamaño) y el descuento de combinar.
const CATALOGO = [
  { id: "chasis-grafitado", nombre: "Chasis", activo: true, duracionMinutos: 120, precio: 29990, l: 34990 },
  { id: "ducha-grafitada", nombre: "Ducha", activo: true, duracionMinutos: 60, precio: 19990 },
  { id: "transformador-oxido-wurth", nombre: "Pintado", activo: true, duracionMinutos: 60, precio: 99990 },
];
function db(consultados: string[], catalogo = CATALOGO) {
  let i = -1;
  return {
    select: () => ({
      from: (tabla: unknown) => {
        const filas = () => {
          if (tabla === config) return [{ agendaDescuentoCombinadoPct: 20, agendaTopeMinutos: 0 }];
          if (tabla === servicios) i++;
          const s = catalogo.find((x) => x.id === consultados[i]);
          if (!s) return [];
          if (tabla === servicios) return [s];
          if (tabla === precios) return [{ normal: s.precio }];
          if (tabla === preciosTamano) return s.l ? [{ l: s.l }] : [];
          throw new Error("consulta inesperada");
        };
        return { where: () => ({ limit: async () => filas() }), limit: async () => filas() };
      },
    }),
  } as unknown as DbOrTx;
}

const CHASIS = "chasis-grafitado";
const DUCHA = "ducha-grafitada";
const PINTADO = "transformador-oxido-wurth";

describe("conjuntoParaAgendar", () => {
  it("sin adicionales es el servicio solo", async () => {
    for (const vacio of [null, undefined, ""]) {
      expect(await conjuntoParaAgendar(db([CHASIS]), CHASIS, "l", vacio)).toMatchObject({ nombre: "Chasis", precio: 34990, duracion: 120, servicioIds: [CHASIS] });
    }
  });

  it("suma uno o los dos, en el orden de la web aunque lleguen al revés o repetidos", async () => {
    expect(await conjuntoParaAgendar(db([CHASIS, PINTADO]), CHASIS, "l", PINTADO)).toMatchObject({
      nombre: "Chasis + Pintado",
      precio: 134980,
      duracion: 150,
      servicioIds: [CHASIS, PINTADO],
    });
    expect(await conjuntoParaAgendar(db([CHASIS, DUCHA, PINTADO]), CHASIS, "l", `${PINTADO},${DUCHA},${DUCHA}`)).toMatchObject({
      nombre: "Chasis + Ducha + Pintado",
      precio: 154970,
      duracion: 210,
      servicioIds: [CHASIS, DUCHA, PINTADO],
    });
  });

  it("rechaza todo si uno no va con el servicio o ya no se vende", async () => {
    expect(await conjuntoParaAgendar(db([CHASIS, DUCHA]), CHASIS, "l", `${DUCHA},motor`)).toBeNull();
    const sinPintado = CATALOGO.map((s) => (s.id === PINTADO ? { ...s, activo: false } : s));
    expect(await conjuntoParaAgendar(db([CHASIS, DUCHA, PINTADO], sinPintado), CHASIS, "l", `${DUCHA},${PINTADO}`)).toBeNull();
  });
});
