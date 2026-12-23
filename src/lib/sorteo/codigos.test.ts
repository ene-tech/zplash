import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DURACION_CODIGOS_SORTEO_MS, emitirCodigosSorteo, verificarCodigosSorteo } from "./codigos";

const D = { email: "persona@gmail.com", telefono: "+56912345678", patente: "ABCD12", nombre: "Ana Pérez" };
let secretoAnterior: string | undefined;

beforeAll(() => {
  secretoAnterior = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "secreto-de-prueba";
});
afterAll(() => {
  process.env.SESSION_SECRET = secretoAnterior;
});

const otro = (c: string) => (c === "123456" ? "654321" : "123456");

describe("códigos de correo y SMS del sorteo", () => {
  it("acepta los dos códigos emitidos para ese correo y ese celular", () => {
    const { codigoCorreo, codigoSms, comprobante } = emitirCodigosSorteo(D);
    expect(codigoCorreo).toMatch(/^\d{6}$/);
    expect(codigoSms).toMatch(/^\d{6}$/);
    expect(verificarCodigosSorteo(comprobante, D, codigoCorreo, codigoSms)).toBe("ok");
  });

  it("el comprobante no lleva ninguno de los códigos", () => {
    const { codigoCorreo, codigoSms, comprobante } = emitirCodigosSorteo(D);
    const payload = Buffer.from(comprobante.split(".")[0], "base64url").toString("utf8");
    expect(payload).not.toContain(codigoCorreo);
    expect(payload).not.toContain(codigoSms);
  });

  it("pide los dos: con uno solo bueno, o cruzados, no pasa", () => {
    const { codigoCorreo, codigoSms, comprobante } = emitirCodigosSorteo(D);
    expect(verificarCodigosSorteo(comprobante, D, codigoCorreo, otro(codigoSms))).toBe("incorrecto");
    expect(verificarCodigosSorteo(comprobante, D, otro(codigoCorreo), codigoSms)).toBe("incorrecto");
    if (codigoCorreo !== codigoSms) {
      expect(verificarCodigosSorteo(comprobante, D, codigoSms, codigoCorreo)).toBe("incorrecto");
    }
  });

  it("no sirve con otro correo, celular, patente o nombre, ni con el comprobante alterado", () => {
    const { codigoCorreo, codigoSms, comprobante } = emitirCodigosSorteo(D);
    for (const cambio of [{ email: "otra@gmail.com" }, { telefono: "+56987654321" }, { patente: "WXYZ99" }, { nombre: "Otro" }]) {
      expect(verificarCodigosSorteo(comprobante, { ...D, ...cambio }, codigoCorreo, codigoSms)).toBe("incorrecto");
    }
    const [payload, f] = comprobante.split(".");
    const alterado = Buffer.from(JSON.stringify({ m: D.email, t: D.telefono, p: D.patente, n: D.nombre, e: Date.now() + 10 ** 9 })).toString("base64url");
    expect(verificarCodigosSorteo(`${alterado}.${f}`, D, codigoCorreo, codigoSms)).toBe("incorrecto");
    expect(verificarCodigosSorteo(`${payload}.x${f}`, D, codigoCorreo, codigoSms)).toBe("incorrecto");
    expect(verificarCodigosSorteo("basura", D, codigoCorreo, codigoSms)).toBe("incorrecto");
  });

  it("vence a los 10 minutos", () => {
    const ahora = Date.now();
    const { codigoCorreo, codigoSms, comprobante } = emitirCodigosSorteo(D, ahora);
    expect(verificarCodigosSorteo(comprobante, D, codigoCorreo, codigoSms, ahora + DURACION_CODIGOS_SORTEO_MS - 1)).toBe("ok");
    expect(verificarCodigosSorteo(comprobante, D, codigoCorreo, codigoSms, ahora + DURACION_CODIGOS_SORTEO_MS + 1)).toBe("vencido");
  });
});
