import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configCapiMensajeria, cuerpoPurchaseCtwa, enviarPurchaseCtwa } from "./metaCapiMensajeria";

const COMPRA = {
  ventaId: "v123",
  valor: 9990,
  ctwaClid: "ARAd0wXyZ_clic",
  telefono: "+56912345678",
  email: "  Ana@Ejemplo.CL ",
  clienteId: "cli-1",
  fecha: "2026-11-21T12:00:00.000Z",
};

const sha = (v: string) => crypto.createHash("sha256").update(v, "utf8").digest("hex");

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
  vi.unstubAllGlobals();
});

describe("cuerpoPurchaseCtwa", () => {
  beforeEach(() => {
    process.env.META_WABA_ID = "waba-123";
    delete process.env.META_CAPI_TEST_EVENT_CODE;
  });

  it("arma el evento de mensajería con el clic en claro y la persona hasheada", () => {
    const cuerpo = cuerpoPurchaseCtwa(COMPRA) as { data: Record<string, unknown>[] };
    const evento = cuerpo.data[0];
    expect(evento.event_name).toBe("Purchase");
    expect(evento.event_id).toBe("v123");
    expect(evento.action_source).toBe("business_messaging");
    expect(evento.messaging_channel).toBe("whatsapp");
    // Segundos, no milisegundos.
    expect(evento.event_time).toBe(Math.floor(Date.parse(COMPRA.fecha) / 1000));
    expect(evento.custom_data).toEqual({ currency: "CLP", value: 9990 });
    expect(evento.user_data).toEqual({
      // Identificadores de Meta: van en claro.
      ctwa_clid: "ARAd0wXyZ_clic",
      whatsapp_business_account_id: "waba-123",
      // Teléfono: solo dígitos con código de país y sin "+".
      ph: [sha("56912345678")],
      // Correo: minúsculas y sin espacios.
      em: [sha("ana@ejemplo.cl")],
      external_id: [sha("cli-1")],
      country: [sha("cl")],
    });
  });

  it("sin teléfono ni correo manda solo lo que se sabe", () => {
    const cuerpo = cuerpoPurchaseCtwa({ ventaId: "v1", valor: 100, ctwaClid: "c" }, 1764000000000) as {
      data: { user_data: Record<string, unknown>; event_time: number }[];
    };
    expect(cuerpo.data[0].user_data).toEqual({ ctwa_clid: "c", whatsapp_business_account_id: "waba-123", country: [sha("cl")] });
    // Sin fecha de la venta se usa "ahora".
    expect(cuerpo.data[0].event_time).toBe(1764000000);
  });

  it("el código de prueba viaja solo si está puesto", () => {
    expect(cuerpoPurchaseCtwa(COMPRA)).not.toHaveProperty("test_event_code");
    process.env.META_CAPI_TEST_EVENT_CODE = "TEST123";
    expect(cuerpoPurchaseCtwa(COMPRA)).toHaveProperty("test_event_code", "TEST123");
  });
});

describe("enviarPurchaseCtwa", () => {
  it("sin dataset o sin token no hace nada (ni un fetch)", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    delete process.env.META_CAPI_DATASET_ID;
    process.env.META_CAPI_TOKEN = "tok";
    expect(configCapiMensajeria()).toBeNull();
    expect(await enviarPurchaseCtwa(COMPRA)).toBe(false);

    process.env.META_CAPI_DATASET_ID = "ds-1";
    delete process.env.META_CAPI_TOKEN;
    delete process.env.META_ADS_TOKEN;
    expect(configCapiMensajeria()).toBeNull();
    expect(await enviarPurchaseCtwa(COMPRA)).toBe(false);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("el token puede ser el de Meta Ads que ya existe", () => {
    process.env.META_CAPI_DATASET_ID = "ds-1";
    delete process.env.META_CAPI_TOKEN;
    process.env.META_ADS_TOKEN = "ads-tok";
    expect(configCapiMensajeria()).toEqual({ dataset: "ds-1", token: "ads-tok" });
  });

  it("no manda nada sin clic o sin monto: ese evento no sirve de nada", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    process.env.META_CAPI_DATASET_ID = "ds-1";
    process.env.META_CAPI_TOKEN = "tok";

    expect(await enviarPurchaseCtwa({ ...COMPRA, ctwaClid: "" })).toBe(false);
    expect(await enviarPurchaseCtwa({ ...COMPRA, valor: 0 })).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("le pega al dataset con el token en el header", async () => {
    const fetchSpy = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
    vi.stubGlobal("fetch", fetchSpy);
    process.env.META_CAPI_DATASET_ID = "ds-1";
    process.env.META_CAPI_TOKEN = "tok";

    expect(await enviarPurchaseCtwa(COMPRA)).toBe(true);
    const [url, opciones] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v21.0/ds-1/events");
    expect((opciones.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    // El token nunca va en el cuerpo ni en la URL.
    expect(url).not.toContain("tok");
    expect(String(opciones.body)).not.toContain("tok");
  });

  // Lo que importa: una venta ya guardada no se puede caer porque Meta falle.
  // El llamador (atribuirVentasCtwa) hace el .catch(); acá se fija que el error
  // sea atrapable y que no traiga datos del cliente.
  it("un error de Meta se puede atrapar y no filtra el teléfono ni el correo", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("rate limited", { status: 429 })));
    process.env.META_CAPI_DATASET_ID = "ds-1";
    process.env.META_CAPI_TOKEN = "tok";

    const error = await enviarPurchaseCtwa(COMPRA).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    const mensaje = (error as Error).message;
    expect(mensaje).toContain("429");
    expect(mensaje).toContain("v123");
    expect(mensaje).not.toContain("56912345678");
    expect(mensaje).not.toContain("ejemplo.cl");
  });

  it("la red caída también se atrapa", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("fetch failed")));
    process.env.META_CAPI_DATASET_ID = "ds-1";
    process.env.META_CAPI_TOKEN = "tok";
    await expect(enviarPurchaseCtwa(COMPRA).catch(() => "atrapado")).resolves.toBe("atrapado");
  });
});
