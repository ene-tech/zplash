import { describe, expect, it } from "vitest";
import { conCodigoDescuento, normalizarSms, segmentosSms, textoFinalSms, urlLinkSms } from "./texto";

describe("urlLinkSms", () => {
  it("arma el link corto y pasa intacto por la normalización GSM-7", () => {
    expect(urlLinkSms("K7P2QX")).toBe("zplash.cl/v/K7P2QX");
    expect(textoFinalSms(`Pagalo aqui: ${urlLinkSms("K7P2QX")}`)).toBe("Pagalo aqui: zplash.cl/v/K7P2QX");
  });
});

describe("normalizarSms", () => {
  it("saca tildes que GSM-7 no tiene pero deja ñ y é", () => {
    expect(normalizarSms("Hola Andrés, ¿cómo está tu camión? Señor")).toBe("Hola Andrés, ¿como esta tu camion? Señor");
  });

  it("borra emojis sin dejar espacios dobles", () => {
    expect(normalizarSms("Hola 👋 Juan 🚿")).toBe("Hola Juan");
  });

  it("deja montos en pesos", () => {
    expect(normalizarSms("Paga solo $2.000")).toBe("Paga solo $2.000");
  });
});

describe("segmentosSms", () => {
  it("160 caracteres son un SMS, 161 son dos", () => {
    expect(segmentosSms("a".repeat(160))).toBe(1);
    expect(segmentosSms("a".repeat(161))).toBe(2);
    expect(segmentosSms("a".repeat(306))).toBe(2);
    expect(segmentosSms("a".repeat(307))).toBe(3);
  });

  it("los caracteres extendidos ocupan doble", () => {
    expect(segmentosSms("€".repeat(80))).toBe(1);
    expect(segmentosSms("€".repeat(81))).toBe(2);
  });
});

describe("textoFinalSms", () => {
  it("no agrega el pie de baja", () => {
    expect(textoFinalSms("Hola Juan 👋")).toBe("Hola Juan");
    expect(textoFinalSms("¡Te esperamos!", "AB12CD")).toBe("¡Te esperamos!");
  });

  it("junta los saltos de línea en una sola línea (no llegan al teléfono)", () => {
    expect(textoFinalSms("Hola Juan\n\nTe esperamos")).toBe("Hola Juan Te esperamos");
  });
});

describe("conCodigoDescuento", () => {
  it("agrega el código si el texto no lo trae", () => {
    expect(conCodigoDescuento("ZPlash: $3.000 de descuento, valido hasta el 10-12-2026 (incluido).", "6BWKAL")).toBe(
      "ZPlash: $3.000 de descuento, valido hasta el 10-12-2026 (incluido). Tu codigo: 6BWKAL."
    );
  });
  it("no lo repite si ya está, ni toca el texto sin código", () => {
    expect(conCodigoDescuento("Vuelve con el codigo QMQFH9 y lava", "qmqfh9")).toBe("Vuelve con el codigo QMQFH9 y lava");
    expect(conCodigoDescuento("Hola", undefined)).toBe("Hola");
  });
  it("el código metido dentro de otra palabra no cuenta", () => {
    expect(conCodigoDescuento("Patente ABC123X", "ABC123")).toBe("Patente ABC123X Tu codigo: ABC123.");
  });
});
