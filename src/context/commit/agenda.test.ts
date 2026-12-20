import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cita } from "@/types";

const upsertCitas = vi.fn();
const cambiarEstadoCitas = vi.fn();
const deleteCitas = vi.fn();
vi.mock("@/lib/serverActions", () => ({ upsertCitas, cambiarEstadoCitas, deleteCitas }));

const { commitCitas } = await import("./agenda");

const CITA: Cita = {
  id: "agw-1",
  servicioIds: ["chasis-grafitado"],
  patente: "ABCD12",
  nombre: "Ana",
  fechaHora: "2026-12-21T13:00:00.000Z",
  duracionMinutos: 120,
  estado: "agendado",
  origen: "publico",
  creadoEn: "2026-12-19T12:00:00Z",
};
const OTRA: Cita = { ...CITA, id: "c-2" };

beforeEach(() => {
  for (const accion of [upsertCitas, cambiarEstadoCitas, deleteCitas]) accion.mockReset().mockResolvedValue(true);
});

describe("commitCitas", () => {
  // Un panel abierto desde antes de que la hora se cobrara en otro equipo no
  // puede devolverle los servicios, la ficha ni las notas que tenía entonces.
  it("al cambiar el estado manda solo el estado", async () => {
    const recibida: Cita = { ...CITA, estado: "recibido" };
    expect((await commitCitas([CITA, OTRA], [recibida, OTRA], "Pedro")).ok).toBe(true);
    expect(cambiarEstadoCitas).toHaveBeenCalledWith([{ id: "agw-1", estado: "recibido" }]);
    expect(upsertCitas).not.toHaveBeenCalled();
  });

  it("la cita nueva, o la que cambia en algo más, va entera", async () => {
    const cobrada: Cita = { ...CITA, estado: "recibido", clienteId: "cl-1", servicioIds: ["chasis-grafitado"] };
    const nueva: Cita = { ...CITA, id: "c-3" };
    await commitCitas([CITA, OTRA], [nueva, cobrada, OTRA], "Pedro");
    expect(upsertCitas).toHaveBeenCalledWith([nueva, cobrada]);
    expect(cambiarEstadoCitas).not.toHaveBeenCalled();
  });

  it("si el estado no se guardó, el guardado completo falla", async () => {
    cambiarEstadoCitas.mockResolvedValue(false);
    expect((await commitCitas([CITA], [{ ...CITA, estado: "recibido" }], "Pedro")).ok).toBe(false);
  });
});
