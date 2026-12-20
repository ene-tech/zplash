import { describe, expect, it } from "vitest";
import {
  autoYTamanoDeNota,
  avisoPagoWeb,
  diaSemanaDe,
  esRetrocesoInvalido,
  lunesDe,
  notaReservaWeb,
  notasDeHoraPagada,
  puedeIngresarTunelDetailing,
  seSuperponen,
  validarDisponibilidad,
  ventasPorCita,
} from "./agenda";
import type { BloqueoAgenda, Cita, HorarioAgenda, Venta } from "@/types";

function horario(diaSemana: number, horaInicio: string, horaFin: string): HorarioAgenda {
  return { id: "h" + diaSemana + horaInicio, diaSemana, horaInicio, horaFin };
}

function cita(overrides: Partial<Cita> = {}): Cita {
  return {
    id: "c1",
    servicioIds: [],
    patente: "AB1234",
    nombre: "JUAN",
    fechaHora: "2026-07-14T10:00:00",
    duracionMinutos: 30,
    estado: "agendado",
    origen: "interno",
    creadoEn: "2026-07-14T09:00:00",
    ...overrides,
  };
}

describe("diaSemanaDe", () => {
  it("calcula el día de semana sin desfase de timezone", () => {
    // 2026-07-14 es martes.
    expect(diaSemanaDe("2026-07-14")).toBe(2);
  });
});

describe("lunesDe", () => {
  it("ancla la semana en el lunes anterior o en el mismo día si ya es lunes", () => {
    // 2026-07-14 martes, 2026-07-13 lunes, 2026-07-19 domingo (cierra esa semana).
    expect(lunesDe("2026-07-14")).toBe("2026-07-13");
    expect(lunesDe("2026-07-13")).toBe("2026-07-13");
    expect(lunesDe("2026-07-19")).toBe("2026-07-13");
  });
});

describe("seSuperponen", () => {
  it("detecta rangos que se cruzan", () => {
    expect(seSuperponen(60, 90, 80, 100)).toBe(true);
  });

  it("no detecta superposición en rangos contiguos", () => {
    expect(seSuperponen(60, 90, 90, 120)).toBe(false);
  });
});

describe("validarDisponibilidad", () => {
  const horarios = [horario(2, "09:00", "18:00")];

  it("acepta un horario dentro del rango sin bloqueos ni citas", () => {
    expect(validarDisponibilidad("2026-07-14", "10:00", 30, horarios, [], [])).toBeNull();
  });

  it("rechaza un horario fuera del rango de atención", () => {
    expect(validarDisponibilidad("2026-07-14", "19:00", 30, horarios, [], [])).toMatch(/fuera del horario/);
  });

  it("rechaza un horario en un día sin atención", () => {
    // 2026-07-15 es miércoles, sin horario configurado.
    expect(validarDisponibilidad("2026-07-15", "10:00", 30, horarios, [], [])).toMatch(/fuera del horario/);
  });

  it("rechaza un horario bloqueado todo el día", () => {
    const bloqueos: BloqueoAgenda[] = [
      { id: "b1", fecha: "2026-07-14", todoElDia: true, creadoEn: "2026-07-01T00:00:00" },
    ];
    expect(validarDisponibilidad("2026-07-14", "10:00", 30, horarios, bloqueos, [])).toMatch(/bloqueado/);
  });

  it("rechaza un horario dentro de un bloqueo puntual", () => {
    const bloqueos: BloqueoAgenda[] = [
      { id: "b1", fecha: "2026-07-14", todoElDia: false, horaInicio: "09:30", horaFin: "11:00", creadoEn: "2026-07-01T00:00:00" },
    ];
    expect(validarDisponibilidad("2026-07-14", "10:00", 30, horarios, bloqueos, [])).toMatch(/bloqueado/);
  });

  it("rechaza un horario que choca con una cita existente", () => {
    const citas = [cita({ fechaHora: "2026-07-14T10:00:00", duracionMinutos: 30 })];
    expect(validarDisponibilidad("2026-07-14", "10:15", 30, horarios, [], citas)).toMatch(/Ya hay una cita/);
  });

  it("ignora citas canceladas al validar choques", () => {
    const citas = [cita({ fechaHora: "2026-07-14T10:00:00", duracionMinutos: 30, estado: "cancelada" })];
    expect(validarDisponibilidad("2026-07-14", "10:15", 30, horarios, [], citas)).toBeNull();
  });

  it("ignora la propia cita al editarla (citaIdExcluir)", () => {
    const citas = [cita({ id: "c-editar", fechaHora: "2026-07-14T10:00:00", duracionMinutos: 30 })];
    expect(validarDisponibilidad("2026-07-14", "10:00", 30, horarios, [], citas, "c-editar")).toBeNull();
  });
});

describe("esRetrocesoInvalido", () => {
  it("bloquea volver a un paso anterior del circuito", () => {
    expect(esRetrocesoInvalido("recibido", "agendado")).toBe(true);
    expect(esRetrocesoInvalido("en_limpieza", "agendado")).toBe(true);
    expect(esRetrocesoInvalido("en_limpieza", "recibido")).toBe(true);
    expect(esRetrocesoInvalido("listo_entrega", "agendado")).toBe(true);
    expect(esRetrocesoInvalido("listo_entrega", "recibido")).toBe(true);
    expect(esRetrocesoInvalido("listo_entrega", "en_limpieza")).toBe(true);
  });

  it("permite avanzar o quedarse en el mismo estado", () => {
    expect(esRetrocesoInvalido("agendado", "recibido")).toBe(false);
    expect(esRetrocesoInvalido("recibido", "en_limpieza")).toBe(false);
    expect(esRetrocesoInvalido("en_limpieza", "listo_entrega")).toBe(false);
    expect(esRetrocesoInvalido("recibido", "recibido")).toBe(false);
  });

  it("no restringe estados fuera de la secuencia (finales)", () => {
    expect(esRetrocesoInvalido("retirado", "agendado")).toBe(false);
    expect(esRetrocesoInvalido("listo_entrega", "cancelada")).toBe(false);
  });
});

describe("ventasPorCita y avisoPagoWeb", () => {
  const venta = (v: Partial<Venta>) => ({ id: "wp-1", precio: 53982, creadoPor: "Automático (Webpay)", citaId: "c1", ...v }) as Venta;
  const deLaHora = (...ventas: Venta[]) => ventasPorCita(ventas).get("c1");
  const DEL_MESON = venta({ id: "v1", creadoPor: "Pedro" });

  it("avisa el pago web de la hora, no lo cobrado en el mesón", () => {
    expect(avisoPagoWeb("agendado", deLaHora(venta({})))).toEqual({ cls: "ok", texto: "Pagada en la web: $53.982" });
    expect(avisoPagoWeb("agendado", deLaHora(DEL_MESON))).toBeNull();
    expect(avisoPagoWeb("agendado", deLaHora(venta({ citaId: undefined })))).toBeNull();
  });

  it("para saber si falta cobrarla cuenta también lo del mesón", () => {
    expect(deLaHora(DEL_MESON)).toHaveLength(1);
    expect(deLaHora()).toBeUndefined();
  });

  it("sigue pagada con una devolución parcial y deja de estarlo con la total", () => {
    const devolucion = (precio: number) => venta({ id: "reembolso-wp-1", precio, creadoPor: "Automático (Reembolso)", citaId: undefined });
    expect(deLaHora(venta({}), devolucion(-10000))).toHaveLength(1);
    expect(deLaHora(venta({}), devolucion(-53982))).toBeUndefined();
  });

  it("marca en rojo lo que hay que devolver: pagada dos veces, en la web y en el local, o con la hora cancelada", () => {
    expect(avisoPagoWeb("agendado", deLaHora(venta({}), venta({ id: "wp-2" })))).toMatchObject({ cls: "bad" });
    expect(avisoPagoWeb("agendado", deLaHora(DEL_MESON, venta({})))).toMatchObject({ cls: "bad" });
    expect(avisoPagoWeb("cancelada", deLaHora(venta({})))).toMatchObject({ cls: "bad" });
  });
});

describe("notasDeHoraPagada", () => {
  it("saca lo de cobrar en el local y conserva el auto y el tamaño", () => {
    const pagada = "Agendada en la web · Toyota Hilux · tamaño L · PAGADA en la web";
    expect(notasDeHoraPagada("Agendada en la web sin pago · Toyota Hilux · tamaño L · se cobra en el local")).toBe(pagada);
    expect(notasDeHoraPagada(pagada)).toBe(pagada);
    expect(notasDeHoraPagada(undefined)).toBeNull();
  });
});

describe("nota de una hora agendada en la web", () => {
  it("el mesón lee de vuelta el auto y el tamaño", () => {
    expect(autoYTamanoDeNota(notaReservaWeb("RAM 2500", "xl"))).toEqual({ auto: "RAM 2500", tamano: "xl" });
    expect(autoYTamanoDeNota(notaReservaWeb("Toyota Yaris", "s"))).toEqual({ auto: "Toyota Yaris", tamano: "s" });
    expect(autoYTamanoDeNota(notaReservaWeb(null, "l"))).toEqual({ auto: "", tamano: "l" });
    expect(autoYTamanoDeNota(notasDeHoraPagada(notaReservaWeb("RAM 2500", "xl"))!)).toEqual({ auto: "RAM 2500", tamano: "xl" });
  });

  it("sin tamaño en la nota no inventa uno", () => {
    for (const nota of [undefined, "", "Cliente frecuente", notaReservaWeb()]) {
      expect(autoYTamanoDeNota(nota)).toEqual({ auto: "", tamano: null });
    }
  });
});

describe("puedeIngresarTunelDetailing", () => {
  it("permite el ingreso cuando el vehículo ya está en el local (Recibido, En Limpieza, Listo para Entrega)", () => {
    expect(puedeIngresarTunelDetailing("recibido")).toBe(true);
    expect(puedeIngresarTunelDetailing("en_limpieza")).toBe(true);
    expect(puedeIngresarTunelDetailing("listo_entrega")).toBe(true);
  });

  it("rechaza el ingreso si el vehículo todavía no ha llegado o si la cita ya se cerró", () => {
    expect(puedeIngresarTunelDetailing("agendado")).toBe(false);
    expect(puedeIngresarTunelDetailing("retirado")).toBe(false);
    expect(puedeIngresarTunelDetailing("cancelada")).toBe(false);
    expect(puedeIngresarTunelDetailing("no_asistio")).toBe(false);
  });
});
