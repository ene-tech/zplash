import { describe, expect, it } from "vitest";
import { haceCuanto, tocaRecordar } from "./derivaciones";

const aviso = "2026-12-21T14:00:00.000Z";
const despues = (horas: number) => new Date(new Date(aviso).getTime() + horas * 3600_000);

describe("tocaRecordar", () => {
  it("insiste a 1, 3 y 12 horas del aviso anterior, y nunca una cuarta vez", () => {
    expect(tocaRecordar({ recordatorios: 0, ultimoAvisoEn: aviso }, despues(0.9))).toBe(false);
    expect(tocaRecordar({ recordatorios: 0, ultimoAvisoEn: aviso }, despues(1))).toBe(true);
    expect(tocaRecordar({ recordatorios: 1, ultimoAvisoEn: aviso }, despues(2))).toBe(false);
    expect(tocaRecordar({ recordatorios: 1, ultimoAvisoEn: aviso }, despues(3))).toBe(true);
    expect(tocaRecordar({ recordatorios: 2, ultimoAvisoEn: aviso }, despues(12))).toBe(true);
    expect(tocaRecordar({ recordatorios: 3, ultimoAvisoEn: aviso }, despues(100))).toBe(false);
  });
});

describe("haceCuanto", () => {
  it("escribe la espera en minutos, horas o días", () => {
    expect(haceCuanto(aviso, despues(0.5))).toBe("30 min");
    expect(haceCuanto(aviso, despues(1))).toBe("1 hora");
    expect(haceCuanto(aviso, despues(13))).toBe("13 horas");
    expect(haceCuanto(aviso, despues(60))).toBe("3 días");
  });
});
