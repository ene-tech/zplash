import { describe, expect, it } from "vitest";
import { desgloseVenta, indexarCuponesPorCodigo, motivoDescuento } from "./desgloseVenta";

const cupones = indexarCuponesPorCodigo([
  { codigo: "Z2QWWB", tipo: "descuento" as const, valor: 3000, esPorcentaje: false, nombreLote: "ROGER MUÑOZ", creadoPor: "Administrador" },
  { codigo: "PCT20", tipo: "descuento" as const, valor: 20, esPorcentaje: true, nombreLote: "20%" },
  { codigo: "VALE1", tipo: "vale" as const, valor: 0, esPorcentaje: false, nombreLote: "Vale" },
]);

describe("desgloseVenta", () => {
  it("sin cupón: lista = total, sin descuento", () => {
    expect(desgloseVenta({ precio: 9990 }, cupones)).toMatchObject({ precioLista: 9990, descuento: 0, total: 9990, cuponSinMonto: false });
  });

  it("cupón de monto fijo: reconstruye la lista (caso LBLC48, manual de Administración)", () => {
    const d = desgloseVenta({ precio: 6990, cuponCodigo: "z2qwwb" }, cupones);
    expect(d).toMatchObject({
      precioLista: 9990,
      descuento: 3000,
      total: 6990,
      cuponNombre: "ROGER MUÑOZ",
      motivo: "Cupón manual de Administración",
    });
    expect(d.motivo).not.toContain("ROGER");
  });

  it("cupón de porcentaje: despeja la lista", () => {
    expect(desgloseVenta({ precio: 7992, cuponCodigo: "PCT20" }, cupones)).toMatchObject({ precioLista: 9990, descuento: 1998, total: 7992 });
  });

  it("código desconocido o vale: no inventa monto", () => {
    expect(desgloseVenta({ precio: 6990, cuponCodigo: "NOEXISTE" }, cupones)).toMatchObject({
      descuento: 0,
      cuponSinMonto: true,
      motivo: "Cupón NOEXISTE",
    });
    expect(desgloseVenta({ precio: 0, cuponCodigo: "VALE1" }, cupones)).toMatchObject({ descuento: 0, cuponSinMonto: true, motivo: "Cupón VALE1" });
  });

  it("sin cupón no inventa motivo", () => {
    expect(desgloseVenta({ precio: 9990 }, cupones).motivo).toBeUndefined();
  });
});

function glosa(creadoPor: string, nombreLote = "JUAN PÉREZ", codigo = "ABC123") {
  return motivoDescuento({ creadoPor, nombreLote, tipo: "descuento", codigo });
}

describe("motivoDescuento", () => {
  it.each(["18", "30", "45", "65", "90"])("SMS sin visitas a los %s días", (dias) => {
    expect(glosa(`regla-whatsapp:sms-sin-visita-${dias}`, "Vuelve - sin visitas")).toBe(
      `Vuelve, sin visitas (SMS automático, ${dias} días)`
    );
  });

  it("correo automático a los 45 días, con o sin el prefijo de la regla", () => {
    expect(glosa("correo-sin-visita-45", "Vuelve - sin visitas")).toBe("Vuelve, sin visitas (correo automático, 45 días)");
    expect(glosa("regla-whatsapp:correo-sin-visita-45", "Vuelve - sin visitas")).toBe("Vuelve, sin visitas (correo automático, 45 días)");
  });

  it("lote Vuelve - sin visitas con otro creadoPor", () => {
    expect(glosa("regla-whatsapp:correo-sin-visita-18", "Vuelve - sin visitas")).toBe("Vuelve, sin visitas");
    expect(glosa("script-vuelve", "Vuelve - sin visitas")).toBe("Vuelve, sin visitas");
  });

  it("próxima visita por la regla o por el lote", () => {
    expect(glosa("regla-whatsapp:sms-proxima-visita", "otro")).toBe("Próxima visita (después de un lavado)");
    expect(glosa("otro", "Próxima visita")).toBe("Próxima visita (después de un lavado)");
  });

  it("referidos", () => {
    expect(glosa("regla-whatsapp:sms-regla-referidos-plan-mes")).toBe("Referido");
    expect(glosa("referidos-cron")).toBe("Referido");
  });

  it("campaña: muestra el lote", () => {
    expect(glosa("campana-lluvia-5999", "Lluvia $5.999")).toBe("Campaña: Lluvia $5.999");
  });

  it("cupón manual de Administración o Gerencia: nunca el nombre del cliente", () => {
    expect(glosa("Administrador", "ROGER MUÑOZ")).toBe("Cupón manual de Administración");
    expect(glosa("Gerencia", "ROGER MUÑOZ")).toBe("Cupón manual de Gerencia");
    expect(glosa("Gerencia (Ana)", "ROGER MUÑOZ")).toBe("Cupón manual de Gerencia");
    expect(glosa("Administrador", "Próxima visita")).toBe("Cupón manual de Administración");
    for (const m of [glosa("Administrador"), glosa("Gerencia"), glosa("Gerencia (Ana)")]) {
      expect(m).not.toContain("ROGER");
      expect(m).not.toContain("JUAN");
    }
  });

  it("landing, bot de WhatsApp y seguidor de Instagram", () => {
    expect(glosa("landing-web")).toBe("Descuento web (landing)");
    expect(glosa("whatsapp-bot")).toBe("Bot de WhatsApp");
    expect(glosa("Instagram")).toBe("Seguidor de Instagram");
  });

  it("si no calza, el código y nunca el lote (puede ser el nombre del cliente)", () => {
    expect(glosa("Operador turno mañana", "JUAN PÉREZ", "ZX9")).toBe("Cupón ZX9");
    expect(glosa("Gerencia Norte", "JUAN PÉREZ", "ZX9")).toBe("Cupón ZX9");
  });
});
