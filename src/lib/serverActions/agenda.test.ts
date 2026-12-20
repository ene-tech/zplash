import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cita } from "@/types";

let conSesion = true;
vi.mock("@/lib/session", () => ({ tieneSesionValida: async () => conSesion, tieneModulo: async () => false }));
vi.mock("@/lib/pagos/pagoCitaAgendada", () => ({}));

const estados = new Map<string, Cita["estado"]>();
const guardarEstado = vi.fn();
const guardarEnteras = vi.fn();
vi.mock("@/lib/dataAccess", () => ({
  getEstadosCitas: async () => estados,
  cambiarEstadoCitas: (c: Cita[]) => guardarEstado(c),
  upsertCitas: (c: Cita[]) => guardarEnteras(c),
}));

const { cambiarEstadoCitas } = await import("./agenda");

const cita = (id: string, estado: Cita["estado"] = "recibido"): Cita => ({
  id,
  servicioIds: ["chasis-grafitado"],
  patente: "ABCD12",
  nombre: "Ana",
  fechaHora: "2026-12-21T13:00:00.000Z",
  duracionMinutos: 120,
  estado,
  origen: "interno",
  creadoEn: "2026-12-19T12:00:00Z",
});

beforeEach(() => {
  conSesion = true;
  estados.clear();
  guardarEstado.mockReset().mockResolvedValue(true);
  guardarEnteras.mockReset().mockResolvedValue(true);
});

describe("cambiarEstadoCitas", () => {
  it("avanza el circuito, pero no lo devuelve ni reabre una hora cerrada", async () => {
    estados.set("avanza", "agendado").set("retrocede", "en_limpieza").set("cerrada", "cancelada");
    expect(await cambiarEstadoCitas([cita("avanza"), cita("retrocede"), cita("cerrada")])).toBe(true);
    expect(guardarEstado).toHaveBeenCalledWith([cita("avanza")]);
    expect(guardarEnteras).toHaveBeenCalledWith([]);
  });

  // El mesón registra el servicio y marca "Recibido" antes de que el alta llegue
  // a la base: si se descartara, la pantalla diría Recibido y la base Agendado.
  it("la que todavía no está en la base se guarda entera", async () => {
    expect(await cambiarEstadoCitas([cita("recien-registrada")])).toBe(true);
    expect(guardarEnteras).toHaveBeenCalledWith([cita("recien-registrada")]);
  });

  it("si no se pudo guardar, lo dice", async () => {
    guardarEnteras.mockResolvedValue(false);
    expect(await cambiarEstadoCitas([cita("recien-registrada")])).toBe(false);
  });

  it("sin sesión no guarda", async () => {
    conSesion = false;
    expect(await cambiarEstadoCitas([cita("c1")])).toBe(false);
    expect(guardarEstado).not.toHaveBeenCalled();
    expect(guardarEnteras).not.toHaveBeenCalled();
  });
});
