import { beforeEach, describe, expect, it, vi } from "vitest";
import { LAVADO_UNICO_WEB_TIPO, PROMOS_LAVADOS } from "@/lib/helpers";

// Lo que se fija acá: el cobro de un toque del link del SMS nunca cobra dos
// veces (un lavado pagado por link, sea por el toque o por Webpay; un intento
// cortado se le pregunta a Transbank antes de cobrar de nuevo), cobra el
// precio recalculado con el descuento web de la patente y deja la misma venta
// "Lavado único (Web)" que Webpay.

// Orden de las lecturas de un cobro normal: compras en curso de la patente
// (reconciliación), reserva en curso (dentro del lock), cobro aprobado por
// este link, lavado web desde el SMS, precios.
let respuestas: unknown[][] = [];
const updates: Record<string, unknown>[] = [];
const inserts: Record<string, unknown>[] = [];
const siguiente = () => Promise.resolve(respuestas.shift() ?? []);
const thenable = {
  then: (ok: (v: unknown) => unknown, err?: (e: unknown) => unknown) => siguiente().then(ok, err),
};
const trasWhere = { ...thenable, limit: siguiente };
// `from()` se await-ea directo en el select de precios (sin where).
const trasFrom = { ...thenable, where: () => trasWhere };
const update = () => ({
  set: (valores: Record<string, unknown>) => ({
    where: () => {
      updates.push(valores);
      return Promise.resolve();
    },
  }),
});
const fakeTx = {
  execute: () => Promise.resolve(),
  select: () => ({ from: () => trasFrom }),
  update,
  transaction: (cb: (tx: unknown) => Promise<unknown>) => cb(fakeTx),
};
vi.mock("@/db", () => ({
  getDb: () => ({
    transaction: (cb: (tx: unknown) => Promise<unknown>) => cb(fakeTx),
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        inserts.push(v);
        return Promise.resolve();
      },
    }),
    update,
  }),
}));

let suscripcion: Record<string, unknown> | null = null;
vi.mock("@/lib/dataAccess/oneclick", () => ({ obtenerSuscripcionOneclickCobrablePorPatente: () => Promise.resolve(suscripcion) }));
let cupon: Record<string, unknown> | null = null;
vi.mock("./cuponPlan", () => ({ buscarCuponDescuentoLavado: () => Promise.resolve(cupon) }));
const pagosAplicados: Record<string, unknown>[] = [];
vi.mock("./aplicarPagoAprobado", () => ({
  aplicarPagoAprobado: (p: Record<string, unknown>) => {
    pagosAplicados.push(p);
    return Promise.resolve({ vencimiento: null });
  },
}));
const tickets: Record<string, unknown>[] = [];
vi.mock("./aplicarRetornoWebpay", () => ({
  insertarTickets: (_db: unknown, generar: () => Record<string, unknown>[]) => {
    tickets.push(...generar());
    return Promise.resolve();
  },
}));
const autorizarCobro = vi.fn((..._args: unknown[]) => Promise.resolve<{ response_code?: number; authorization_code?: string } | null>({ response_code: 0, authorization_code: "a1" }));
let estadoTransbank: { response_code?: number; authorization_code?: string } | null = null;
vi.mock("./oneclickCobro", () => ({
  MSG_COBRO_SIN_CONFIRMAR: "sin confirmar (plan)",
  autorizarCobro: (...args: unknown[]) => autorizarCobro(...args),
  consultarCobro: () => Promise.resolve(estadoTransbank),
}));

import { cobrarCompraOneclick, cobrarLavadoOneclick } from "./cobrarLavadoOneclick";

const link = {
  codigo: "K7P2QXAB",
  campana: "vuelve",
  clienteId: "c1",
  patente: "ABCD12",
  nombre: "Carolina",
  telefono: "+56911112222",
  nonGrato: false,
  enviadoEn: "2026-11-10T12:00:00.000Z",
};
const cortada = (codigoLink: string) => ({
  id: "cocortado",
  patente: "ABCD12",
  monto: 9990,
  cuponCodigo: null,
  concepto: "lavado_unico",
  codigoLink,
  suscripcionId: "s1",
  creadoEn: new Date().toISOString(),
});
const contacto = [{ email: "c@x.cl", telefono: "+56911112222" }];

describe("cobrarLavadoOneclick", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    respuestas = [];
    updates.length = 0;
    inserts.length = 0;
    pagosAplicados.length = 0;
    tickets.length = 0;
    suscripcion = { id: "s1", patente: "ABCD12", username: "ABCD12", tbkUser: "tbk1", email: "c@x.cl", telefono: "+56911112222" };
    cupon = null;
    estadoTransbank = null;
  });

  it("cobra el lavado con el descuento web y deja la venta Lavado único (Web)", async () => {
    cupon = { codigo: "VUELVE1", valor: 3000, esPorcentaje: false };
    // precios vacío = precio por defecto $9.990
    respuestas = [[], [], [], [], []];

    const { estado } = await cobrarLavadoOneclick(link);

    expect(estado).toBe("aprobada");
    expect(autorizarCobro).toHaveBeenCalledWith("ABCD12", "tbk1", expect.stringMatching(/^co[0-9a-z]{12,}$/), 6990);
    expect(inserts).toEqual([expect.objectContaining({ codigoLink: "K7P2QXAB", monto: 6990, cuponCodigo: "VUELVE1", estado: "en_curso" })]);
    expect(pagosAplicados).toEqual([
      expect.objectContaining({ patente: "ABCD12", monto: 6990, cuponCodigo: "VUELVE1", esServicioAdicional: true, tipoVentaNuevo: LAVADO_UNICO_WEB_TIPO }),
    ]);
    expect(updates).toContainEqual(expect.objectContaining({ estado: "aprobada", authorizationCode: "a1" }));
  });

  it("un link que ya tiene un cobro aprobado no vuelve a cobrar", async () => {
    respuestas = [[], [], [{ id: "coviejo" }]];

    await expect(cobrarLavadoOneclick(link)).rejects.toThrow(/ya está pagado/);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("si ya pagó el lavado por Webpay desde el SMS, el toque no cobra otro", async () => {
    respuestas = [[], [], [], [{ id: "v-webpay" }]];

    await expect(cobrarLavadoOneclick(link)).rejects.toThrow(/ya está pagado/);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("un intento cortado sin respuesta del banco frena el cobro", async () => {
    respuestas = [[cortada(link.codigo)]];

    await expect(cobrarLavadoOneclick(link)).rejects.toThrow(/No pudimos confirmar el pago/);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("un intento cortado de este link que el banco sí aprobó se aplica y no se cobra de nuevo", async () => {
    respuestas = [[cortada(link.codigo)], contacto];
    estadoTransbank = { response_code: 0, authorization_code: "a9" };

    const { estado } = await cobrarLavadoOneclick(link);

    expect(estado).toBe("aprobada");
    expect(autorizarCobro).not.toHaveBeenCalled();
    expect(pagosAplicados).toEqual([expect.objectContaining({ monto: 9990, ventaId: "oc-cocortado", email: "c@x.cl" })]);
  });

  it("uno cortado de OTRO link se aplica sin hacerse pasar por el de este; el lavado que deja frena un segundo cobro", async () => {
    // El lavado aplicado es un "Lavado único (Web)" posterior al SMS: el
    // cliente ya tiene uno pagado sin canjear, así que no se cobra otro.
    respuestas = [[cortada("OTROLINK")], contacto, [], [], [{ id: "oc-cocortado" }]];
    estadoTransbank = { response_code: 0, authorization_code: "a9" };

    await expect(cobrarLavadoOneclick(link)).rejects.toThrow(/ya está pagado/);
    expect(pagosAplicados).toEqual([expect.objectContaining({ ventaId: "oc-cocortado" })]);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("rechazo del banco: queda rechazada y no deja venta", async () => {
    respuestas = [[], [], [], [], []];
    autorizarCobro.mockResolvedValueOnce({ response_code: -1 });

    const { estado } = await cobrarLavadoOneclick(link);

    expect(estado).toBe("rechazada");
    expect(pagosAplicados).toEqual([]);
    expect(updates).toContainEqual(expect.objectContaining({ estado: "rechazada", ventaId: null }));
  });

  it("si el descuento cubre todo no se cobra (se usa en el local)", async () => {
    cupon = { codigo: "GRATIS", valor: 100, esPorcentaje: true };
    respuestas = [[], [], [], [], []];

    await expect(cobrarLavadoOneclick(link)).rejects.toThrow(/úsalo en el local/);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("sin tarjeta guardada o cliente non grato no cobra", async () => {
    suscripcion = null;
    await expect(cobrarLavadoOneclick(link)).rejects.toThrow(/tarjeta guardada/);
    await expect(cobrarLavadoOneclick({ ...link, nonGrato: true })).rejects.toThrow();
    expect(autorizarCobro).not.toHaveBeenCalled();
  });
});

// Mi Cuenta (con sesión, sin link): el lavado y los packs de tickets. Orden de
// las lecturas: compras en curso (reconciliación), reserva en curso, precios
// y, si es pack, la ficha (correo de los tickets).
describe("cobrarCompraOneclick desde Mi Cuenta", () => {
  const precioPack4 = [{ plan: PROMOS_LAVADOS.promo_5_lavados.key, normal: 19990, promo: 0 }];

  beforeEach(() => {
    vi.clearAllMocks();
    respuestas = [];
    updates.length = 0;
    inserts.length = 0;
    pagosAplicados.length = 0;
    tickets.length = 0;
    suscripcion = { id: "s1", patente: "ABCD12", username: "ABCD12", tbkUser: "tbk1", email: "c@x.cl", telefono: "+56911112222" };
    cupon = null;
    estadoTransbank = null;
  });

  it("cobra el pack de 4 sin cupón, deja la venta del pack y sus 4 tickets para la patente", async () => {
    cupon = { codigo: "VUELVE1", valor: 3000, esPorcentaje: false };
    respuestas = [[], [], [], precioPack4, [{ email: "ficha@x.cl" }]];

    const { estado } = await cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados" });

    expect(estado).toBe("aprobada");
    expect(autorizarCobro).toHaveBeenCalledWith("ABCD12", "tbk1", expect.any(String), 19990);
    expect(inserts).toEqual([expect.objectContaining({ concepto: "promo_5_lavados", codigoLink: null, cuponCodigo: null, monto: 19990 })]);
    expect(pagosAplicados).toEqual([
      expect.objectContaining({ monto: 19990, cuponCodigo: null, esServicioAdicional: true, tipoVentaNuevo: `${PROMOS_LAVADOS.promo_5_lavados.key} (Web)` }),
    ]);
    expect(tickets).toHaveLength(4);
    expect(tickets.every((t) => t.patenteAsignada === "ABCD12" && t.email === "ficha@x.cl" && t.valor === Math.round(19990 / 4))).toBe(true);
  });

  it("los tickets quedan con el correo de quien compra desde Mi Cuenta", async () => {
    respuestas = [[], [], [], precioPack4, [{ email: "ficha@x.cl" }]];

    await cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados", emailSesion: "Sesion@X.cl" });

    expect(tickets).toHaveLength(4);
    expect(tickets.every((t) => t.email === "sesion@x.cl")).toBe(true);
  });

  it("una tarjeta solo para compras guardada por otro correo no se cobra desde otra sesión ni desde el link", async () => {
    suscripcion = { ...suscripcion, soloCompras: true, email: "pagador@x.cl" };

    await expect(cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados", emailSesion: "dueno-ficha@x.cl" })).rejects.toThrow(
      /la guardó otra persona/
    );
    await expect(cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados" })).rejects.toThrow(/la guardó otra persona/);
    expect(autorizarCobro).not.toHaveBeenCalled();
    expect(inserts).toEqual([]);
  });

  it("la tarjeta solo para compras sí la cobra quien la guardó, y tras inscribirla", async () => {
    suscripcion = { ...suscripcion, soloCompras: true, email: "pagador@x.cl" };
    respuestas = [[], [], [], precioPack4, [{ email: "ficha@x.cl" }]];

    const { estado } = await cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados", emailSesion: " PAGADOR@x.cl " });
    expect(estado).toBe("aprobada");

    respuestas = [[], [], [], precioPack4, [{ email: "ficha@x.cl" }]];
    tickets.length = 0;
    const r2 = await cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados", trasInscribir: true });
    expect(r2.estado).toBe("aprobada");
    // Los tickets del pack son de quien pagó, no del correo de la ficha.
    expect(tickets.every((t) => t.email === "pagador@x.cl")).toBe(true);
  });

  it("la misma compra aprobada hace menos de un minuto no se cobra otra vez (doble toque)", async () => {
    respuestas = [[], [], [{ id: "co-recien" }]];

    await expect(cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados", emailSesion: "c@x.cl" })).rejects.toThrow(/ya se hizo recién/);
    expect(autorizarCobro).not.toHaveBeenCalled();
    expect(inserts).toEqual([]);
  });

  it("un pack apagado ($0 o sin fila de precio) no se cobra", async () => {
    respuestas = [[], [], [], []];

    await expect(cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_2_lavados" })).rejects.toThrow(/no está disponible/);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("el lavado sin link no mira los links del SMS y cobra el precio con el descuento", async () => {
    cupon = { codigo: "VUELVE1", valor: 3000, esPorcentaje: false };
    respuestas = [[], [], [], []];

    const { estado } = await cobrarCompraOneclick({ patente: "ABCD12", concepto: "lavado_unico" });

    expect(estado).toBe("aprobada");
    expect(autorizarCobro).toHaveBeenCalledWith("ABCD12", "tbk1", expect.any(String), 6990);
    expect(tickets).toEqual([]);
  });

  it("un pack cortado que el banco sí cobró se aplica con sus tickets antes de cobrar lo nuevo", async () => {
    const packCortado = { ...cortada("x"), codigoLink: null, concepto: "promo_5_lavados", monto: 19990 };
    respuestas = [[packCortado], contacto, [{ email: "ficha@x.cl" }], [{ id: "otro-en-curso" }]];
    estadoTransbank = { response_code: 0, authorization_code: "a9" };

    // Lo nuevo choca con otra reserva en curso: se frena sin cobrar, pero lo
    // cortado ya quedó aplicado con sus 4 tickets.
    await expect(cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados" })).rejects.toThrow(/No pudimos confirmar/);
    expect(pagosAplicados).toEqual([expect.objectContaining({ ventaId: "oc-cocortado", tipoVentaNuevo: `${PROMOS_LAVADOS.promo_5_lavados.key} (Web)` })]);
    expect(tickets).toHaveLength(4);
    expect(autorizarCobro).not.toHaveBeenCalled();
  });

  it("rechazo del banco en un pack: sin venta ni tickets", async () => {
    respuestas = [[], [], [], precioPack4];
    autorizarCobro.mockResolvedValueOnce({ response_code: -1 });

    const { estado } = await cobrarCompraOneclick({ patente: "ABCD12", concepto: "promo_5_lavados" });

    expect(estado).toBe("rechazada");
    expect(pagosAplicados).toEqual([]);
    expect(tickets).toEqual([]);
  });
});
