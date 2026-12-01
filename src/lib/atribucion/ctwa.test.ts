import { describe, expect, it } from "vitest";
import type { ReferralAnuncioWhatsapp } from "@/types";
import {
  atribucionDeReferral,
  CTWA_RUTA,
  CTWA_UTM_MEDIUM,
  CTWA_UTM_SOURCE,
  esPrimeraVentaAtribuida,
  fbclidDeSourceUrl,
  fichasPorTelefono,
  filaAtribucionCtwa,
  patchAtribucionCliente,
} from "./ctwa";

// El referral real que mandó Meta en noviembre (ad set 120251746721160183).
const REFERRAL: ReferralAnuncioWhatsapp = {
  source_url: "https://fb.me/2aBcDeF?fbclid=IwAR_prueba",
  source_id: "120251746721160183",
  source_type: "ad",
  headline: "Lavado Full Túnel",
  body: "Tu primer lavado con $2.000 de descuento",
  media_type: "image",
  ctwa_clid: "ARAd0wXyZ_clic",
};

const CLIC = "2026-11-20T15:00:00.000Z";

describe("atribucionDeReferral", () => {
  it("se queda con el anuncio, el clic y el fbclid del source_url", () => {
    expect(atribucionDeReferral(REFERRAL)).toEqual({
      sourceId: "120251746721160183",
      ctwaClid: "ARAd0wXyZ_clic",
      fbclid: "IwAR_prueba",
    });
  });

  it("sin anuncio ni clic no hay nada que atribuir", () => {
    expect(atribucionDeReferral(null)).toBeNull();
    expect(atribucionDeReferral(undefined)).toBeNull();
    expect(atribucionDeReferral({})).toBeNull();
    expect(atribucionDeReferral({ source_type: "ad", headline: "Solo el titular" })).toBeNull();
  });

  it("basta uno de los dos", () => {
    expect(atribucionDeReferral({ source_id: "123" })).toEqual({ sourceId: "123" });
    expect(atribucionDeReferral({ ctwa_clid: "abc" })).toEqual({ ctwaClid: "abc" });
  });
});

describe("fbclidDeSourceUrl", () => {
  it("lo saca de la query, venga como venga la URL", () => {
    expect(fbclidDeSourceUrl("https://fb.me/x?fbclid=IwAR1&otro=1")).toBe("IwAR1");
    expect(fbclidDeSourceUrl("/promo?fbclid=IwAR2")).toBe("IwAR2");
  });

  it("no lanza con una URL inservible ni inventa un valor", () => {
    expect(fbclidDeSourceUrl(undefined)).toBeUndefined();
    expect(fbclidDeSourceUrl("")).toBeUndefined();
    expect(fbclidDeSourceUrl("no es una url")).toBeUndefined();
    expect(fbclidDeSourceUrl("https://fb.me/x")).toBeUndefined();
    expect(fbclidDeSourceUrl("https://fb.me/x?fbclid=")).toBeUndefined();
  });
});

describe("patchAtribucionCliente", () => {
  it("un cliente del mesón pasa a META_WHATSAPP con el anuncio y el clic", () => {
    expect(patchAtribucionCliente({ origen: "LOCAL" }, REFERRAL, CLIC)).toEqual({
      metaSourceId: "120251746721160183",
      metaCtwaClid: "ARAd0wXyZ_clic",
      metaAtribuidoEn: CLIC,
      origen: "META_WHATSAPP",
    });
  });

  it("una ficha sin origen (filas viejas) también se marca", () => {
    expect(patchAtribucionCliente({}, REFERRAL, CLIC)?.origen).toBe("META_WHATSAPP");
  });

  it("WEB no se pisa nunca: se le copia el anuncio pero el origen queda WEB", () => {
    const patch = patchAtribucionCliente({ origen: "WEB" }, REFERRAL, CLIC);
    expect(patch).not.toHaveProperty("origen");
    expect(patch?.metaSourceId).toBe("120251746721160183");
  });

  it("WEB tampoco cambia si la ficha es posterior al clic", () => {
    expect(patchAtribucionCliente({ origen: "WEB", creadoEn: "2026-11-20T18:00:00.000Z" }, REFERRAL, CLIC)).not.toHaveProperty("origen");
  });

  // Al anuncio se le cuenta la reactivación (la marca y la venta), pero no el
  // origen: a este cliente no lo trajo el anuncio, ya era cliente.
  it("una ficha anterior al clic conserva su origen y recibe igual la marca", () => {
    expect(patchAtribucionCliente({ origen: "LOCAL", creadoEn: "2026-06-01T12:00:00.000Z" }, REFERRAL, CLIC)).toEqual({
      metaSourceId: "120251746721160183",
      metaCtwaClid: "ARAd0wXyZ_clic",
      metaAtribuidoEn: CLIC,
    });
  });

  it("la ficha creada en o después del clic sí pasa a META_WHATSAPP", () => {
    expect(patchAtribucionCliente({ origen: "LOCAL", creadoEn: CLIC }, REFERRAL, CLIC)?.origen).toBe("META_WHATSAPP");
    expect(patchAtribucionCliente({ origen: "LOCAL", creadoEn: "2026-11-20T15:00:30.000Z" }, REFERRAL, CLIC)?.origen).toBe("META_WHATSAPP");
  });

  it("sin creadoEn legible se comporta como antes: pasa a META_WHATSAPP", () => {
    expect(patchAtribucionCliente({ origen: "LOCAL", creadoEn: null }, REFERRAL, CLIC)?.origen).toBe("META_WHATSAPP");
    expect(patchAtribucionCliente({ origen: "LOCAL", creadoEn: "no es una fecha" }, REFERRAL, CLIC)?.origen).toBe("META_WHATSAPP");
  });

  // La base devuelve timestamptz como "2026-06-01 12:00:00+00", no en ISO.
  it("lee el formato de fecha que devuelve Postgres", () => {
    expect(patchAtribucionCliente({ origen: "LOCAL", creadoEn: "2026-06-01 12:00:00+00" }, REFERRAL, CLIC)).not.toHaveProperty("origen");
  });

  // Primer toque gana: alguien que ya era cliente del anuncio A y después toca
  // el anuncio B sigue contando para A.
  it("un cliente ya atribuido no se re-atribuye", () => {
    expect(patchAtribucionCliente({ origen: "META_WHATSAPP", metaAtribuidoEn: "2026-10-01T00:00:00.000Z" }, REFERRAL, CLIC)).toBeNull();
  });

  it("un referral vacío no toca la ficha", () => {
    expect(patchAtribucionCliente({ origen: "LOCAL" }, {}, CLIC)).toBeNull();
    expect(patchAtribucionCliente({ origen: "LOCAL" }, null, CLIC)).toBeNull();
  });
});

describe("esPrimeraVentaAtribuida", () => {
  const venta = { id: "v2", fecha: "2026-11-21T12:00:00.000Z" };

  it("la primera venta después del clic es la del anuncio", () => {
    expect(esPrimeraVentaAtribuida(venta, CLIC, [venta])).toBe(true);
  });

  it("una venta anterior al clic no cuenta como competencia", () => {
    // Ya era cliente: esa venta vieja no se reescribe, y la nueva igual se
    // atribuye porque es lo que el anuncio trajo de vuelta.
    expect(esPrimeraVentaAtribuida(venta, CLIC, [venta, { id: "v1", fecha: "2026-06-01T12:00:00.000Z" }])).toBe(true);
  });

  it("la segunda venta desde el clic ya no se atribuye", () => {
    expect(esPrimeraVentaAtribuida(venta, CLIC, [venta, { id: "v1", fecha: "2026-11-20T18:00:00.000Z" }])).toBe(false);
  });

  it("la propia venta es anterior al clic: no se atribuye", () => {
    expect(esPrimeraVentaAtribuida({ id: "v0", fecha: "2026-11-01T12:00:00.000Z" }, CLIC, [])).toBe(false);
  });

  it("sin atribución del cliente no hay nada que decidir", () => {
    expect(esPrimeraVentaAtribuida(venta, null, [])).toBe(false);
    expect(esPrimeraVentaAtribuida(venta, undefined, [])).toBe(false);
    expect(esPrimeraVentaAtribuida(venta, "no es una fecha", [])).toBe(false);
  });

  // Dos ventas del mismo carrito con la misma fecha: gana una sola, siempre la
  // misma, sin importar en qué orden lleguen las filas.
  it("empate exacto de fecha: se queda el id menor", () => {
    const a = { id: "va", fecha: venta.fecha };
    const b = { id: "vb", fecha: venta.fecha };
    expect(esPrimeraVentaAtribuida(a, CLIC, [a, b])).toBe(true);
    expect(esPrimeraVentaAtribuida(b, CLIC, [a, b])).toBe(false);
  });
});

// Lo que decide a qué ficha se engancha una conversación suelta cuando el
// cliente aparece por el mesón. El número de WhatsApp viene de Meta en E.164;
// el de la ficha lo tipea el operador como le sale.
describe("fichasPorTelefono", () => {
  it("normaliza el teléfono de la ficha al formato de WhatsApp", () => {
    const mapa = fichasPorTelefono([
      { clienteId: "c1", telefono: "9 1234 5678" },
      { clienteId: "c2", telefono: "+56 9 8765 4321" },
    ]);
    expect([...mapa]).toEqual([
      ["+56912345678", "c1"],
      ["+56987654321", "c2"],
    ]);
  });

  it("deja fuera lo que no es un celular chileno", () => {
    expect(fichasPorTelefono([{ clienteId: "c1", telefono: "+569" }, { clienteId: "c2", telefono: "221234567" }, { clienteId: "c3", telefono: null }]).size).toBe(0);
  });

  it("dos autos de la misma persona: gana la primera ficha, siempre la misma", () => {
    const pares = [
      { clienteId: "c1", telefono: "+56912345678" },
      { clienteId: "c2", telefono: "912345678" },
    ];
    expect(fichasPorTelefono(pares).get("+56912345678")).toBe("c1");
  });
});

describe("filaAtribucionCtwa", () => {
  it("mapea el referral a la fila de atribucion_campana", () => {
    expect(filaAtribucionCtwa({ ventaId: "v9", referral: REFERRAL, capturadoEn: CLIC })).toEqual({
      id: "ctwa-v9",
      ventaId: "v9",
      buyOrder: null,
      suscripcionId: null,
      toque: "primera",
      utmSource: CTWA_UTM_SOURCE,
      utmMedium: CTWA_UTM_MEDIUM,
      utmCampaign: null,
      utmContent: "120251746721160183",
      utmTerm: null,
      fbclid: "IwAR_prueba",
      ctwaClid: "ARAd0wXyZ_clic",
      fbc: null,
      fbp: null,
      ruta: CTWA_RUTA,
      capturadoEn: CLIC,
    });
  });

  it("sin fbclid en el source_url la columna queda null, no vacía", () => {
    const fila = filaAtribucionCtwa({ ventaId: "v9", referral: { source_id: "123", ctwa_clid: "abc" }, capturadoEn: CLIC });
    expect(fila?.fbclid).toBeNull();
    expect(fila?.utmContent).toBe("123");
  });

  it("sin referral útil no se inventa una fila", () => {
    expect(filaAtribucionCtwa({ ventaId: "v9", referral: {}, capturadoEn: CLIC })).toBeNull();
  });
});
