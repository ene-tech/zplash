import { describe, expect, it } from "vitest";
import type { Cita } from "@/types";
import { validarRegistroServicioAdicional, type DatosValidacionServicioAdicional } from "./validarRegistroServicioAdicional";

// Cobrar en el mesón una hora agendada en la web. 2026-12-21 es lunes.
const cita = (c: Partial<Cita> = {}): Cita => ({
  id: "agw-1",
  servicioIds: ["chasis-grafitado"],
  patente: "ABCD12",
  nombre: "Ana",
  fechaHora: new Date("2026-12-21T10:00:00").toISOString(),
  duracionMinutos: 150,
  estado: "agendado",
  origen: "publico",
  creadoEn: "2026-12-19T12:00:00Z",
  ...c,
});

const validar = (d: Partial<DatosValidacionServicioAdicional>) =>
  validarRegistroServicioAdicional({
    lineasCount: 1,
    hayServicioDeCatalogo: true,
    tamanoElegido: true,
    nombre: "ANA",
    telefonoValor: "+56911112222",
    emailValor: "ana@ejemplo.com",
    vehiculoValor: "Toyota Yaris",
    estadoPago: "pagado",
    montoAbono: 0,
    montoAbonoMinimo: 0,
    totalListado: 54980,
    metodoPago: "efectivo",
    horarioConfigurado: true,
    horaCita: "10:00",
    fechaCita: "2026-12-21",
    duracionCita: 150,
    horariosAgenda: [{ id: "h1", diaSemana: 1, horaInicio: "09:00", horaFin: "19:00" }],
    bloqueosAgenda: [],
    citasDelDiaCita: [cita()],
    tipoDoc: "Boleta",
    razonSocialValor: "",
    rutRawValor: "",
    direccionValor: "",
    giroValor: "",
    ...d,
  });

const OCUPADA = { ok: false, error: "Ya hay una cita agendada en ese horario." };

describe("validarRegistroServicioAdicional con una hora de la web", () => {
  it("la hora web no choca consigo misma al cobrarla", () => {
    expect(validar({ citaWeb: cita() }).ok).toBe(true);
    expect(validar({})).toEqual(OCUPADA);
  });

  it("si la reserva no traía el tamaño, hay que elegirlo: de él sale el precio", () => {
    expect(validar({ citaWeb: cita(), tamanoElegido: false }).ok).toBe(false);
    expect(validar({ tamanoElegido: false, hayServicioDeCatalogo: false, citasDelDiaCita: [] }).ok).toBe(true);
  });

  it("se puede cobrar aunque ese día se haya bloqueado después", () => {
    const bloqueosAgenda = [{ id: "b1", fecha: "2026-12-21", todoElDia: true, creadoEn: "2026-12-20T12:00:00Z" }];
    expect(validar({ citaWeb: cita(), bloqueosAgenda }).ok).toBe(true);
    expect(validar({ citaWeb: cita(), bloqueosAgenda, horaCita: "11:00" }).ok).toBe(false);
  });

  it("si se mueve o se alarga, no puede pisar la hora de otro", () => {
    const otra = cita({ id: "c-otra", patente: "ZZZZ99", fechaHora: new Date("2026-12-21T12:30:00").toISOString(), duracionMinutos: 60 });
    const citasDelDiaCita = [cita(), otra];
    expect(validar({ citaWeb: cita(), citasDelDiaCita }).ok).toBe(true);
    expect(validar({ citaWeb: cita(), citasDelDiaCita, horaCita: "11:00" })).toEqual(OCUPADA);
    expect(validar({ citaWeb: cita(), citasDelDiaCita, duracionCita: 180 })).toEqual(OCUPADA);
    expect(validar({ citaWeb: cita(), citasDelDiaCita, horaCita: "14:00" }).ok).toBe(true);
  });
});
