import { beforeEach, describe, expect, it, vi } from "vitest";

const graph = vi.hoisted(() => ({ comentariosRecientes: vi.fn(), enviarDmInstagram: vi.fn(), responderComentarioPorDm: vi.fn() }));
const golpes = vi.hoisted(() => new Map<string, { n: number; hasta: number }>());
vi.mock("./graph", () => graph);
vi.mock("@/lib/rateLimit", () => ({
  rateLimited: async (clave: string, limite: number, ventana: number) => {
    const previo = golpes.get(clave);
    const fila = previo && previo.hasta > Date.now() ? { ...previo, n: previo.n + 1 } : { n: 1, hasta: Date.now() + ventana };
    golpes.set(clave, fila);
    return fila.n > limite;
  },
  olvidarIntentos: async (clave: string) => void golpes.delete(clave),
}));

const { pideLinkSorteo, responderComentariosSorteo } = await import("./linkSorteo");
const ABIERTO = new Date("2027-01-10T12:00:00-03:00");

const MINUTO = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ now: ABIERTO });
  golpes.clear();
  vi.resetAllMocks();
});

describe("pideLinkSorteo", () => {
  it.each(["LAVADO", "lavado!! 🚗", "Lavados", "LAVADOOO🔥", "@ana.perez lavado @juan_1"])("reconoce %s", (t) => expect(pideLinkSorteo(t)).toBe(true));
  it.each(["¿cuánto sale el lavado?", "ZPLASH", "@lavado", "", undefined])("ignora %s", (t) => expect(pideLinkSorteo(t)).toBe(false));
});

describe("responderComentariosSorteo", () => {
  it("contesta solo los LAVADO, una vez por persona", async () => {
    graph.comentariosRecientes.mockResolvedValue([
      { id: "1", autor: "ana", texto: "LAVADO" },
      { id: "2", autor: "juan", texto: "qué buen local" },
      { id: "3", autor: "ana", texto: "@juan lavado" },
    ]);
    expect(await responderComentariosSorteo(ABIERTO)).toEqual({ enviados: 1, fallidos: 0 });
    vi.advanceTimersByTime(5 * 24 * 60 * MINUTO);
    expect(await responderComentariosSorteo(ABIERTO)).toEqual({ enviados: 0, fallidos: 0 });
    expect(graph.responderComentarioPorDm).toHaveBeenCalledTimes(1);
    expect(graph.responderComentarioPorDm).toHaveBeenCalledWith("1", expect.stringContaining("https://zplash.cl/sorteo"));
  });

  it("si Meta falla reintenta a la media hora, con tope", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    graph.comentariosRecientes.mockResolvedValue([{ id: "1", autor: "ana", texto: "LAVADO" }]);
    graph.responderComentarioPorDm.mockRejectedValue(new Error("x"));
    await responderComentariosSorteo(ABIERTO);
    vi.advanceTimersByTime(2 * MINUTO);
    await responderComentariosSorteo(ABIERTO);
    expect(graph.responderComentarioPorDm).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(31 * MINUTO);
      await responderComentariosSorteo(ABIERTO);
    }
    expect(graph.responderComentarioPorDm).toHaveBeenCalledTimes(24);
  });

  it("con Meta caído corta la pasada y después les llega a todos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    graph.comentariosRecientes.mockResolvedValue(Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, autor: `p${i}`, texto: "LAVADO" })));
    graph.responderComentarioPorDm.mockRejectedValue(new Error("x"));
    expect(await responderComentariosSorteo(ABIERTO)).toEqual({ enviados: 0, fallidos: 5 });
    graph.responderComentarioPorDm.mockResolvedValue(undefined);
    expect((await responderComentariosSorteo(ABIERTO)).enviados).toBe(7);
    vi.advanceTimersByTime(31 * MINUTO);
    expect((await responderComentariosSorteo(ABIERTO)).enviados).toBe(5);
  });

  it("cerradas las inscripciones no hace nada", async () => {
    await responderComentariosSorteo(new Date("2027-01-25T00:00:00-03:00"));
    expect(graph.comentariosRecientes).not.toHaveBeenCalled();
  });
});
