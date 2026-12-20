import { describe, expect, it } from "vitest";
import { INSCRIPCION_FALLIDA } from "./oneclick";
import { planAMedias } from "./planAMedias";

const ahora = new Date("2026-12-19T15:00:00.000Z");
const base = {
  estado: "pendiente",
  plan: null,
  tbkUser: null,
  tokenInscripcion: null,
  creadoEn: "2026-12-01T12:00:00.000Z",
  actualizadoEn: "2026-12-10T12:00:00.000Z",
};
const rechazado = { estado: "rechazada", fecha: "2026-12-15T12:00:00.000Z" };

describe("planAMedias", () => {
  it("fue a Transbank y no volvió: con el plan que eligió y la fecha del último intento", () => {
    expect(planAMedias(base, null, ahora)).toEqual({ motivo: "sin_terminar", plan: "Plan X5", fecha: base.actualizadoEn });
    expect(planAMedias({ ...base, plan: "Plan X3" }, null, ahora)?.plan).toBe("Plan X3");
  });

  it("inscripción fallida: avisa si quería el plan, aunque ya haya tenido otra tarjeta", () => {
    const fallida = { ...base, tokenInscripcion: INSCRIPCION_FALLIDA.plan };
    expect(planAMedias({ ...fallida, estado: "cancelada" }, null, ahora)?.motivo).toBe("no_resulto");
    expect(planAMedias({ ...fallida, estado: "cancelada", tbkUser: "tbk" }, rechazado, ahora)?.motivo).toBe("no_resulto");
    expect(planAMedias({ ...fallida, estado: "suspendida", tbkUser: "tbk" }, rechazado, ahora)?.motivo).toBe("no_resulto");
  });

  it("inscripción fallida de quien solo guardaba la tarjeta: no avisa", () => {
    const fallida = { ...base, tokenInscripcion: INSCRIPCION_FALLIDA.soloTarjeta };
    expect(planAMedias({ ...fallida, estado: "cancelada" }, null, ahora)).toBeNull();
    expect(planAMedias({ ...fallida, estado: "suspendida", tbkUser: "tbk" }, null, ahora)).toBeNull();
  });

  it("de antes de la marca: cancelada sin tarjeta es una inscripción fallida; con tarjeta es una baja", () => {
    expect(planAMedias({ ...base, estado: "cancelada" }, null, ahora)?.motivo).toBe("no_resulto");
    expect(planAMedias({ ...base, estado: "cancelada", tbkUser: "tbk" }, rechazado, ahora)).toBeNull();
    // Después de la marca, una cancelada sin ella es una baja (Admin → Suscripciones).
    const enero = new Date("2027-01-10T12:00:00.000Z");
    expect(planAMedias({ ...base, estado: "cancelada", actualizadoEn: "2027-01-05T12:00:00.000Z" }, null, enero)).toBeNull();
  });

  it("activa: solo si el último cobro salió rechazado", () => {
    const activa = { ...base, estado: "activa", tbkUser: "tbk" };
    expect(planAMedias(activa, rechazado, ahora)).toEqual({ motivo: "cobro_rechazado", plan: "Plan X5", fecha: rechazado.fecha });
    expect(planAMedias(activa, { ...rechazado, estado: "aprobada" }, ahora)).toBeNull();
    expect(planAMedias(activa, null, ahora)).toBeNull();
  });

  it("no avisa por guardar una tarjeta, por una suspendida, ni por un intento de hace más de 60 días", () => {
    expect(planAMedias({ ...base, estado: "pendiente_solo_tarjeta" }, null, ahora)).toBeNull();
    expect(planAMedias({ ...base, estado: "suspendida", tbkUser: "tbk" }, rechazado, ahora)).toBeNull();
    expect(planAMedias({ ...base, actualizadoEn: "2026-10-15T12:00:00.000Z" }, null, ahora)).toBeNull();
  });
});
