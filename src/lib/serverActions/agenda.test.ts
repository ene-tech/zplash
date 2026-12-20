import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cita } from "@/types";

let conSesion = true;
vi.mock("@/lib/session", () => ({ tieneSesionValida: async () => conSesion, tieneModulo: async () => false }));
vi.mock("@/lib/pagos/pagoCitaAgendada", () => ({}));

const estados = new Map<string, Cita["estado"]>();
const guardar = vi.fn();
vi.mock("@/lib/dataAccess", () => ({
  getEstadosCitas: async () => estados,
  cambiarEstadoCitas: (c: Pick<Cita, "id" | "estado">[]) => guardar(c),
}));

const { cambiarEstadoCitas } = await import("./agenda");

beforeEach(() => {
  conSesion = true;
  estados.clear();
  guardar.mockReset().mockResolvedValue(true);
});

describe("cambiarEstadoCitas", () => {
  it("avanza el circuito, pero no lo devuelve ni reabre una hora cerrada", async () => {
    estados.set("avanza", "agendado").set("retrocede", "en_limpieza").set("cerrada", "cancelada");
    await cambiarEstadoCitas([
      { id: "avanza", estado: "recibido" },
      { id: "retrocede", estado: "recibido" },
      { id: "cerrada", estado: "recibido" },
      { id: "no-existe", estado: "recibido" },
    ]);
    expect(guardar).toHaveBeenCalledWith([{ id: "avanza", estado: "recibido" }]);
  });

  it("sin sesión no guarda", async () => {
    conSesion = false;
    expect(await cambiarEstadoCitas([{ id: "c1", estado: "recibido" }])).toBe(false);
    expect(guardar).not.toHaveBeenCalled();
  });
});
