import { describe, expect, it } from "vitest";
import { destinoLinkCorto } from "./linksCortos";
import {
  aplicarConsentimiento,
  incorporarVisita,
  parsearAtribucion,
  toqueDesdeParams,
  VENTANA_ATRIBUCION_MS,
  type Toque,
} from "./visita";

const AHORA = Date.parse("2026-11-30T12:00:00.000Z");

function toque(params: string, ruta = "/servicios/plan-mensual", en = AHORA): Toque {
  const t = toqueDesdeParams(new URLSearchParams(params), ruta, en);
  if (!t) throw new Error("se esperaba un toque");
  return t;
}

describe("incorporarVisita", () => {
  it("el primer link con campaña queda como primera y última", () => {
    const marca = incorporarVisita(null, toque("utm_source=sms&utm_medium=sms&utm_campaign=x5_dic26"), AHORA);
    expect(marca?.primera?.utm_campaign).toBe("x5_dic26");
    expect(marca?.ultima?.utm_campaign).toBe("x5_dic26");
    expect(marca?.primera).not.toBe(marca?.ultima);
  });

  it("un aviso posterior pisa la última y conserva la primera", () => {
    const primera = incorporarVisita(null, toque("utm_source=sms&utm_campaign=x5_dic26", "/c/x5", AHORA - 1000), AHORA);
    const marca = incorporarVisita(primera, toque("utm_source=meta&utm_medium=cpc&utm_campaign=x5_ads&fbclid=IwAR1"), AHORA);
    expect(marca?.primera?.utm_campaign).toBe("x5_dic26");
    expect(marca?.ultima).toMatchObject({ utm_source: "meta", utm_campaign: "x5_ads", fbclid: "IwAR1" });
  });

  it("entrar sin campaña no borra la marca", () => {
    const previa = incorporarVisita(null, toque("utm_campaign=x5_dic26"), AHORA);
    expect(incorporarVisita(previa, null, AHORA + 1000)?.ultima?.utm_campaign).toBe("x5_dic26");
    expect(toqueDesdeParams(new URLSearchParams("item=plan&patente=AB1234"), "/pagar", AHORA)).toBeNull();
  });

  it("fbclid solo también cuenta como marca", () => {
    const marca = incorporarVisita(null, toque("fbclid=IwAR9"), AHORA);
    expect(marca?.ultima?.fbclid).toBe("IwAR9");
    expect(marca?.ultima?.utm_campaign).toBeUndefined();
  });

  it("si la primera venció, la última que sigue vigente ocupa su lugar", () => {
    const previa = incorporarVisita(null, toque("utm_campaign=sms_viejo", "/servicios/plan-mensual", AHORA - VENTANA_ATRIBUCION_MS + 1000), AHORA);
    const despues = incorporarVisita(
      { primera: { ...previa!.primera!, en: AHORA - VENTANA_ATRIBUCION_MS - 1 }, ultima: previa!.ultima },
      toque("utm_campaign=x5_ads"),
      AHORA
    );
    expect(despues?.primera?.utm_campaign).toBe("sms_viejo");
    expect(despues?.ultima?.utm_campaign).toBe("x5_ads");
  });

  it("una marca de más de 30 días no se arrastra a la compra", () => {
    const vieja = incorporarVisita(null, toque("utm_campaign=vieja", "/servicios/plan-mensual", AHORA - VENTANA_ATRIBUCION_MS - 1), AHORA);
    expect(vieja?.ultima).toBeUndefined();
    const fresca = incorporarVisita(null, toque("utm_campaign=nueva"), AHORA);
    expect(incorporarVisita(fresca, null, AHORA + VENTANA_ATRIBUCION_MS + 1)?.ultima).toBeUndefined();
  });
});

describe("consentimiento", () => {
  const fbp = "fb.1.1700000000.1234567890";
  const fbc = "fb.1.1700000000.IwAR1";

  it("sin aceptar no guarda las cookies del píxel, y rechazar las saca", () => {
    const visita = incorporarVisita(null, toque("utm_campaign=x5_dic26"), AHORA);
    const sinDecidir = aplicarConsentimiento(visita, { fbp, fbc }, false, AHORA);
    expect(sinDecidir?.fbp).toBeUndefined();
    expect(sinDecidir?.fbc).toBeUndefined();

    const aceptada = aplicarConsentimiento(visita, { fbp, fbc }, true, AHORA);
    expect(aceptada?.fbp).toBe(fbp);
    expect(aceptada?.fbc).toBe(fbc);
    expect(aplicarConsentimiento(aceptada, { fbp, fbc }, false, AHORA)?.fbp).toBeUndefined();
  });

  it("ignora un valor que no tiene forma de cookie de Meta", () => {
    const visita = incorporarVisita(null, toque("utm_campaign=x5_dic26"), AHORA);
    expect(aplicarConsentimiento(visita, { fbp: "no-es-cookie", fbc: "fb.1.x" }, true, AHORA)?.fbp).toBeUndefined();
  });
});

describe("parsearAtribucion", () => {
  it("descarta basura y recorta", () => {
    expect(parsearAtribucion("no-es-json", AHORA)).toBeNull();
    expect(parsearAtribucion("{", AHORA)).toBeNull();
    const largo = "a".repeat(500);
    const raw = JSON.stringify({ ultima: { utm_campaign: largo, en: AHORA, ruta: "https://otro.cl" } });
    const marca = parsearAtribucion(encodeURIComponent(raw), AHORA);
    expect(marca?.ultima?.utm_campaign).toHaveLength(200);
    expect(marca?.ultima?.ruta).toBeUndefined();
  });
});

describe("destinoLinkCorto", () => {
  it("manda /c/x5 y /c/x3 al plan, con la campaña de SMS por defecto", () => {
    expect(destinoLinkCorto("x5", new URLSearchParams())).toBe(
      "/servicios/plan-mensual?utm_source=sms&utm_medium=sms&utm_campaign=x5_dic26"
    );
    expect(destinoLinkCorto("X3", new URLSearchParams())).toBe(
      "/servicios/plan-x3?utm_source=sms&utm_medium=sms&utm_campaign=x5_dic26"
    );
  });

  it("un UTM del link pisa solo ese default y deja pasar fbclid y utm_content", () => {
    const destino = destinoLinkCorto(
      "x5",
      new URLSearchParams("utm_source=email&utm_medium=email&utm_campaign=x5_correo&utm_content=boton&fbclid=IwAR1")
    );
    expect(destino).toBe(
      "/servicios/plan-mensual?utm_source=email&utm_medium=email&utm_campaign=x5_correo&utm_content=boton&fbclid=IwAR1"
    );
  });

  it("no es una ruta de /v ni de /b", () => {
    expect(destinoLinkCorto("K7P2QX", new URLSearchParams())).toBeNull();
    expect(destinoLinkCorto("v", new URLSearchParams())).toBeNull();
  });
});
