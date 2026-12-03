import { afterEach, describe, expect, it, vi } from "vitest";
import { desdeHaceDias, DIAS_HISTORIAL_INICIAL, finDelDiaSantiago, fmtCaducidad } from "./fechas";

describe("finDelDiaSantiago", () => {
  it("lleva un instante a las 23:59:59 de su día en Chile (horario de verano, UTC-3)", () => {
    // 4-nov-2026 15:00 de Chile.
    expect(finDelDiaSantiago(new Date("2026-11-04T18:00:00.000Z"))).toBe("2026-11-05T02:59:59.000Z");
  });

  it("usa el día de Chile y no el de UTC: las 22:00 de Chile ya son el día siguiente en UTC", () => {
    expect(finDelDiaSantiago(new Date("2026-11-05T01:00:00.000Z"))).toBe("2026-11-05T02:59:59.000Z");
  });

  it("en horario de invierno (UTC-4)", () => {
    expect(finDelDiaSantiago(new Date("2026-06-10T15:00:00.000Z"))).toBe("2026-06-11T03:59:59.000Z");
  });

  it("es idempotente", () => {
    const fin = finDelDiaSantiago(new Date("2026-11-04T18:00:00.000Z"));
    expect(finDelDiaSantiago(new Date(fin))).toBe(fin);
  });
});

describe("fmtCaducidad", () => {
  it("muestra el día de Chile del 23:59:59, no el día UTC siguiente", () => {
    expect(fmtCaducidad("2026-11-05T02:59:59.000Z")).toBe("04-11-2026");
  });
});

// El corte del historial que trae el login: lo calculan el server (para el
// WHERE) y el navegador (para saber hasta dónde llega lo que recibió, ver
// historialDesde en @/context/AppContext). Si los dos no dan el MISMO string,
// el navegador da por cubierto un día que nunca se trajo.
describe("desdeHaceDias", () => {
  afterEach(() => vi.useRealTimers());

  it("cuenta días de calendario chileno hacia atrás, incluyendo hoy", () => {
    vi.useFakeTimers().setSystemTime(new Date("2026-12-01T15:00:00.000Z"));
    expect(desdeHaceDias(0)).toBe("2026-12-01");
    expect(desdeHaceDias(30)).toBe("2026-11-01");
  });

  it("usa el día de Chile y no el de UTC: a las 22:00 de Chile en UTC ya es el día siguiente", () => {
    // 1-dic-2026 22:00 de Chile = 2-dic 01:00 UTC.
    vi.useFakeTimers().setSystemTime(new Date("2026-12-02T01:00:00.000Z"));
    expect(desdeHaceDias(0)).toBe("2026-12-01");
    expect(desdeHaceDias(DIAS_HISTORIAL_INICIAL)).toBe("2026-11-01");
  });
});
