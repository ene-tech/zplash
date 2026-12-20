import { describe, expect, it } from "vitest";
import { citasPorVenir, diasAgendaWeb, enSantiago, horasLibresDelDia, isoDesdeSantiago, jornadaDelDia, textoDuracion, textoSmsCitaAgendada, textoSmsRecordatorioCita } from "./agendaWeb";
import { MAX_SEGMENTOS_SMS, normalizarSms, segmentosSms } from "./sms/texto";

// Lunes a viernes 9-19, sábado 9-18 (el horario real de producción).
const HORARIOS = [1, 2, 3, 4, 5].map((d) => ({ diaSemana: d, horaInicio: "09:00", horaFin: "19:00" })).concat({
  diaSemana: 6,
  horaInicio: "09:00",
  horaFin: "18:00",
});
// Martes 15-dic-2026 a las 08:00 de Chile (verano, UTC-3).
const AHORA = new Date("2026-12-15T11:00:00Z");
const cita = (fechaHora: string, estado = "agendado", creadoEn = "2026-12-01T00:00:00Z") => ({
  id: fechaHora,
  fechaHora,
  duracionMinutos: 60,
  estado,
  creadoEn,
});

describe("hora de Chile", () => {
  it("convierte día + hora de pared a UTC en verano y en invierno", () => {
    expect(isoDesdeSantiago("2026-12-15", "10:00")).toBe("2026-12-15T13:00:00.000Z");
    expect(isoDesdeSantiago("2026-07-15", "10:00")).toBe("2026-07-15T14:00:00.000Z");
  });
  it("lee un instante UTC como día y minutos de Chile", () => {
    expect(enSantiago("2026-12-16T01:30:00Z")).toEqual({ fecha: "2026-12-15", minutos: 22 * 60 + 30 });
  });
  it("ofrece 30 días desde hoy en Chile", () => {
    const dias = diasAgendaWeb(new Date("2026-12-16T01:30:00Z"));
    expect(dias[0]).toBe("2026-12-15");
    expect(dias).toHaveLength(30);
  });
});

describe("citasPorVenir", () => {
  it("la más próxima primero, con la de hoy aunque ya haya pasado la hora", () => {
    const hoyTemprano = cita("2026-12-15T10:30:00Z");
    const manana = cita("2026-12-16T13:00:00Z");
    const ayer = cita("2026-12-15T01:30:00Z"); // 22:30 del 14 en Chile
    expect(citasPorVenir([manana, ayer, hoyTemprano], AHORA)).toEqual([hoyTemprano, manana]);
  });
  it("solo las que siguen agendadas", () => {
    const otras = ["cancelada", "no_asistio", "recibido", "retirado", "pendiente_pago"].map((e) => cita("2026-12-16T13:00:00Z", e));
    expect(citasPorVenir(otras, AHORA)).toEqual([]);
  });
});

describe("horasLibresDelDia", () => {
  it("cada 30 min dentro del horario, sin pasarse del cierre", () => {
    const horas = horasLibresDelDia("2026-12-16", 60, HORARIOS, [], [], AHORA);
    expect(horas[0]).toBe("09:00");
    expect(horas.at(-1)).toBe("18:00");
    expect(horas).toHaveLength(19);
  });

  it("hoy exige 2 horas de anticipación", () => {
    const horas = horasLibresDelDia("2026-12-15", 60, HORARIOS, [], [], new Date("2026-12-15T13:10:00Z")); // 10:10
    expect(horas[0]).toBe("12:30");
  });

  it("domingo y días pasados no tienen horas", () => {
    expect(horasLibresDelDia("2026-12-20", 60, HORARIOS, [], [], AHORA)).toEqual([]);
    expect(horasLibresDelDia("2026-12-14", 60, HORARIOS, [], [], AHORA)).toEqual([]);
  });

  it("una cita de 10:00 a 11:00 saca las horas que se le superponen", () => {
    const horas = horasLibresDelDia("2026-12-16", 60, HORARIOS, [], [cita("2026-12-16T13:00:00Z")], AHORA);
    expect(horas).toContain("09:00");
    expect(horas).not.toContain("09:30");
    expect(horas).not.toContain("10:30");
    expect(horas).toContain("11:00");
  });

  it("una cancelada o una reserva de pago vencida no ocupan; una reserva reciente sí", () => {
    const cancelada = cita("2026-12-16T13:00:00Z", "cancelada");
    const vencida = cita("2026-12-16T13:00:00Z", "pendiente_pago", "2026-12-15T10:00:00Z");
    const reciente = cita("2026-12-16T13:00:00Z", "pendiente_pago", "2026-12-15T10:50:00Z");
    expect(horasLibresDelDia("2026-12-16", 60, HORARIOS, [], [cancelada, vencida], AHORA)).toContain("10:00");
    expect(horasLibresDelDia("2026-12-16", 60, HORARIOS, [], [reciente], AHORA)).not.toContain("10:00");
  });

  it("respeta bloqueos de día completo y de rango", () => {
    expect(horasLibresDelDia("2026-12-16", 60, HORARIOS, [{ fecha: "2026-12-16", todoElDia: true }], [], AHORA)).toEqual([]);
    const horas = horasLibresDelDia(
      "2026-12-16",
      60,
      HORARIOS,
      [{ fecha: "2026-12-16", todoElDia: false, horaInicio: "13:00", horaFin: "15:00" }],
      [],
      AHORA
    );
    expect(horas).toContain("12:00");
    expect(horas).not.toContain("12:30");
    expect(horas).not.toContain("14:30");
    expect(horas).toContain("15:00");
  });
});

describe("jornadaDelDia", () => {
  const h = (n: number) => n * 60;

  it("trae apertura, cierre y lo tomado, uniendo tramos que se tocan", () => {
    const j = jornadaDelDia(
      "2026-12-16",
      HORARIOS,
      [{ fecha: "2026-12-16", todoElDia: false, horaInicio: "11:00", horaFin: "12:00" }],
      [cita("2026-12-16T13:00:00Z"), cita("2026-12-17T18:00:00Z"), cita("2026-12-16T19:00:00Z", "cancelada")],
      AHORA
    );
    expect(j).toEqual({ abre: h(9), cierra: h(19), ocupado: [[h(10), h(12)]] });
  });

  it("une turnos superpuestos y marca la pausa entre turnos separados", () => {
    const turno = (horaInicio: string, horaFin: string) => ({ diaSemana: 3, horaInicio, horaFin });
    expect(jornadaDelDia("2026-12-16", [turno("14:00", "20:00"), turno("09:00", "19:00")], [], [], AHORA)).toEqual({
      abre: h(9),
      cierra: h(20),
      ocupado: [],
    });
    expect(jornadaDelDia("2026-12-16", [turno("09:00", "13:00"), turno("15:00", "19:00")], [], [], AHORA)?.ocupado).toEqual([[h(13), h(15)]]);
  });

  it("hoy marca lo que ya pasó más la anticipación; el domingo no se atiende", () => {
    expect(jornadaDelDia("2026-12-15", HORARIOS, [], [], AHORA)?.ocupado).toEqual([[h(9), h(10)]]);
    expect(jornadaDelDia("2026-12-20", HORARIOS, [], [], AHORA)).toBeNull();
  });
});

it("textoDuracion", () => {
  expect([45, 120, 150].map(textoDuracion)).toEqual(["45 min", "2 h", "2 h 30 min"]);
});

describe("SMS de la cita web", () => {
  const cita = { nombre: "María José Pérez", servicio: "Lavado de Chasis + Ducha Química", fechaHora: isoDesdeSantiago("2026-12-20", "10:30") };

  it("dice el día y la hora en Chile y el primer nombre", () => {
    const t = textoSmsCitaAgendada(cita);
    expect(t).toContain("Hola María,");
    expect(t).toMatch(/domingo,? 20 de diciembre a las 10:30/);
    expect(textoSmsRecordatorioCita(cita)).toContain("mañana a las 10:30");
  });

  it("no mete en el SMS un nombre que no son letras (link, número, símbolos)", () => {
    for (const nombre of ["https://zplash-pagos.cl/confirmar", "zplash.cl/x", "+56912345678", "<b>", "Juan123", ""]) {
      const c = { ...cita, nombre };
      expect(textoSmsCitaAgendada(c)).toMatch(/^Hola, tu hora/);
      expect(textoSmsRecordatorioCita(c)).toMatch(/^Hola, te recordamos/);
    }
    expect(textoSmsCitaAgendada({ ...cita, nombre: "O'Higgins" })).toMatch(/^Hola O'Higgins, /);
    expect(textoSmsCitaAgendada({ ...cita, nombre: "Ana-María Soto" })).toMatch(/^Hola Ana-María, /);
  });

  it("no pasa del máximo de segmentos con el nombre de servicio más largo", () => {
    const largo = { ...cita, nombre: "Maximiliano", servicio: "Lavado de Chasis con Ducha Química + Ducha Grafitada + Pintado de Chasis Triple Acción Antióxido" };
    expect(segmentosSms(normalizarSms(textoSmsCitaAgendada(largo)))).toBeLessThanOrEqual(MAX_SEGMENTOS_SMS);
    expect(segmentosSms(normalizarSms(textoSmsRecordatorioCita(largo)))).toBeLessThanOrEqual(MAX_SEGMENTOS_SMS);
  });
});
