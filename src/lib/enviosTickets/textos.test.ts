import { describe, expect, it } from "vitest";
import { asuntoAviso, htmlAviso, limpiarDestinatario, limpiarNombreRemitente, patenteValida, smsAviso, type DatosAviso } from "./textos";

const aviso = (extra: Partial<DatosAviso> = {}): DatosAviso => ({
  regalo: true,
  remitente: "Juan Pérez",
  destinatario: "María Soto",
  cantidad: 1,
  codigos: ["ABC123"],
  vence: "22-01-2027",
  token: "Xy9_aB3-cD4eF5gH",
  ...extra,
});

describe("limpiarDestinatario", () => {
  const ok = { nombre: "  María   Soto ", email: " Maria@Correo.CL ", telefono: "9 8765 4321" };

  it("limpia nombre y correo y deja el celular en +569", () => {
    expect(limpiarDestinatario(ok, "juan@correo.cl")).toEqual({
      ok: true,
      datos: { nombre: "María Soto", email: "maria@correo.cl", telefono: "+56987654321" },
    });
  });

  it("pide nombre, un correo real y un celular chileno", () => {
    expect(limpiarDestinatario({ ...ok, nombre: " " }, "juan@correo.cl").ok).toBe(false);
    expect(limpiarDestinatario({ ...ok, email: "no-es-correo" }, "juan@correo.cl").ok).toBe(false);
    expect(limpiarDestinatario({ ...ok, telefono: "123" }, "juan@correo.cl").ok).toBe(false);
  });

  it("no deja mandárselos a uno mismo", () => {
    const r = limpiarDestinatario(ok, "MARIA@correo.cl");
    expect(r.ok).toBe(false);
  });

  it("ignora lo que no es texto", () => {
    expect(limpiarDestinatario({ nombre: 1, email: {}, telefono: null }, "juan@correo.cl").ok).toBe(false);
  });
});

describe("patenteValida", () => {
  it("normaliza y valida", () => {
    expect(patenteValida(" abcd-12 ")).toBe("ABCD12");
    expect(patenteValida("123")).toBeNull();
    expect(patenteValida(undefined)).toBeNull();
  });
});

describe("textos del aviso", () => {
  it("el asunto distingue regalo de asignación", () => {
    expect(asuntoAviso(aviso())).toBe("🎁 Juan Pérez te regaló un lavado Full Túnel en ZPlash");
    expect(asuntoAviso(aviso({ regalo: false, cantidad: 3 }))).toBe("Te asignaron 3 lavados Full Túnel en ZPlash");
    expect(asuntoAviso(aviso({ remitente: "" }))).toContain("Un cliente de ZPlash te regaló");
  });

  it("el SMS cabe en un mensaje, sin tildes, con link y validez", () => {
    const sms = smsAviso(aviso());
    expect(sms).toBe(
      "ZPlash: Juan te regalo 1 lavado Full Tunel. Registra tu patente en zplash.cl/regalo/Xy9_aB3-cD4eF5gH Codigo: ABC123. Valido hasta el 22-01-2027 (incluido)."
    );
    expect(sms.length).toBeLessThanOrEqual(160);
    // Con varios tickets no van los códigos: no caben.
    const varios = smsAviso(aviso({ regalo: false, cantidad: 4, codigos: ["A1", "B2", "C3", "D4"] }));
    expect(varios).toContain("te asigno 4 lavados Full Tunel");
    expect(varios).not.toContain("Codigo");
    expect(varios.length).toBeLessThanOrEqual(160);
  });

  it("el correo escapa los nombres y lleva el link", () => {
    const html = htmlAviso(aviso({ remitente: "<b>Juan</b>" }));
    expect(html).not.toContain("<b>Juan</b>");
    expect(html).toContain("&lt;b&gt;Juan&lt;/b&gt;");
    expect(html).toContain("https://zplash.cl/regalo/Xy9_aB3-cD4eF5gH");
    expect(html).toContain("aspirado autoservicio");
    expect(html).toContain("Válido hasta el <span style=\"white-space:nowrap;\">22-01-2027</span> (incluido)");
  });
});

describe("limpiarNombreRemitente", () => {
  it("deja solo letras: no se puede colar un link en el SMS", () => {
    expect(limpiarNombreRemitente("José Peña-O'Brien")).toBe("José Peña-O'Brien");
    expect(limpiarNombreRemitente("bco-est.cl/x")).toBe("bco-est cl x");
    expect(limpiarNombreRemitente("  123 ./() ")).toBe("");
    expect(limpiarNombreRemitente(null)).toBe("");
  });
});
