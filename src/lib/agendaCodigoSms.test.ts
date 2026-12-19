import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DURACION_CODIGO_AGENDA_MS, emitirCodigoAgenda, textoSmsCodigoAgenda, verificarCodigoAgenda } from "./agendaCodigoSms";

const TEL = "+56912345678";
let secretoAnterior: string | undefined;

beforeAll(() => {
  secretoAnterior = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "secreto-de-prueba";
});
afterAll(() => {
  process.env.SESSION_SECRET = secretoAnterior;
});

describe("código por SMS de la agenda web", () => {
  it("acepta el código que se emitió para ese celular", () => {
    const { codigo, comprobante } = emitirCodigoAgenda(TEL);
    expect(codigo).toMatch(/^\d{6}$/);
    expect(verificarCodigoAgenda(comprobante, TEL, codigo)).toBe("ok");
  });

  it("el comprobante no lleva el código", () => {
    const { codigo, comprobante } = emitirCodigoAgenda(TEL);
    const payload = Buffer.from(comprobante.split(".")[0], "base64url").toString("utf8");
    expect(payload).not.toContain(codigo);
  });

  it("rechaza otro código, otro celular y un comprobante alterado", () => {
    const { codigo, comprobante } = emitirCodigoAgenda(TEL);
    const otro = codigo === "123456" ? "654321" : "123456";
    expect(verificarCodigoAgenda(comprobante, TEL, otro)).toBe("incorrecto");
    expect(verificarCodigoAgenda(comprobante, "+56987654321", codigo)).toBe("incorrecto");
    // Mismo payload con otro celular adentro y la firma original.
    const [, firma] = comprobante.split(".");
    const falso = Buffer.from(JSON.stringify({ t: "+56987654321", e: Date.now() + 60_000 })).toString("base64url");
    expect(verificarCodigoAgenda(`${falso}.${firma}`, "+56987654321", codigo)).toBe("incorrecto");
    expect(verificarCodigoAgenda("basura", TEL, codigo)).toBe("incorrecto");
    expect(verificarCodigoAgenda(comprobante, TEL, "12ab56")).toBe("incorrecto");
  });

  it("vence a los 10 minutos", () => {
    const ahora = Date.now();
    const { codigo, comprobante } = emitirCodigoAgenda(TEL, ahora);
    expect(verificarCodigoAgenda(comprobante, TEL, codigo, ahora + DURACION_CODIGO_AGENDA_MS - 1)).toBe("ok");
    expect(verificarCodigoAgenda(comprobante, TEL, codigo, ahora + DURACION_CODIGO_AGENDA_MS + 1)).toBe("vencido");
  });

  it("con otra clave del servidor el comprobante no sirve", () => {
    const { codigo, comprobante } = emitirCodigoAgenda(TEL);
    process.env.SESSION_SECRET = "otra-clave";
    try {
      expect(verificarCodigoAgenda(comprobante, TEL, codigo)).toBe("incorrecto");
    } finally {
      process.env.SESSION_SECRET = "secreto-de-prueba";
    }
  });

  it("un comprobante con JSON que no es objeto se rechaza sin romper", () => {
    for (const json of ["null", "1", '"x"']) {
      expect(verificarCodigoAgenda(`${Buffer.from(json).toString("base64url")}.x`, TEL, "123456")).toBe("incorrecto");
    }
  });

  it("el SMS lleva el código y nada que escriba el cliente", () => {
    expect(textoSmsCodigoAgenda("482913")).toMatch(/^482913 es tu código para agendar tu hora en ZPlash\./);
  });
});
