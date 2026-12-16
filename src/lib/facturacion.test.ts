import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cliente, Venta } from "@/types";

const db = vi.hoisted(() => ({ ventas: [] as Venta[], clientes: [] as Cliente[], reservadas: new Set<string>() }));
const emitirFactura = vi.hoisted(() => vi.fn(async () => 123));
const ErrorFactura = vi.hoisted(
  () =>
    class extends Error {
      constructor(message: string, readonly motivo: string) {
        super(message);
      }
    }
);

vi.mock("@/lib/dataAccess/ventas", () => ({
  ventasPorIds: async (ids: string[]) => db.ventas.filter((v) => ids.includes(v.id)),
  ventasPorFolio: async () => [],
  // Igual que el UPDATE condicional: solo toma las que nadie tomó antes.
  reservarVentasFactura: async (ids: string[]) => ids.filter((id) => !db.reservadas.has(id) && (db.reservadas.add(id), true)),
  liberarVentasFactura: async (ids: string[]) => ids.forEach((id) => db.reservadas.delete(id)),
  marcarFacturaEmitida: async () => true,
}));
vi.mock("@/lib/dataAccess/clientes", () => ({
  getClientesByIds: async (ids: string[]) => db.clientes.filter((c) => ids.includes(c.id)),
}));
vi.mock("@/lib/dataAccess/empresas", () => ({ empresaPorRut: async () => null }));
const emitirNotaCreditoBoleta = vi.hoisted(() => vi.fn(async () => 900));
const emitirFacturaDeBoleta = vi.hoisted(() => vi.fn(async () => 901));
vi.mock("@/lib/simplefactura", () => ({ emitirFactura, emitirNotaCreditoBoleta, emitirFacturaDeBoleta, ErrorFactura, pdfFactura: async () => Buffer.from("%PDF") }));
// Tabla cambios_boleta_factura en memoria, con las mismas reservas condicionales.
const cambios = vi.hoisted(() => new Map<string, import("@/types").CambioBoletaFactura>());
vi.mock("@/lib/dataAccess/notasCredito", () => ({
  reservarCambioBoletaFactura: async (c: import("@/types").CambioBoletaFactura) => {
    if ([...cambios.values()].some((x) => x.boletaFolio === c.boletaFolio)) return false;
    cambios.set(c.id, { ...c, notaCreditoFolio: 0 });
    return true;
  },
  borrarCambioBoletaFactura: async (id: string) => void cambios.delete(id),
  obtenerCambioBoletaFactura: async (id: string) => cambios.get(id) ?? null,
  reservarFacturaDeCambio: async (id: string) => {
    const c = cambios.get(id);
    if (!c?.notaCreditoFolio || c.facturaFolio !== undefined) return false;
    c.facturaFolio = 0;
    return true;
  },
  actualizarReceptorCambio: async (id: string, r: Partial<import("@/types").CambioBoletaFactura>) => void Object.assign(cambios.get(id)!, r),
  marcarFoliosCambio: async (id: string, f: { notaCreditoFolio?: number | null; facturaFolio?: number | null }) => {
    const c = cambios.get(id)!;
    if (f.notaCreditoFolio !== undefined) c.notaCreditoFolio = f.notaCreditoFolio ?? undefined;
    if (f.facturaFolio !== undefined) c.facturaFolio = f.facturaFolio ?? undefined;
    return true;
  },
}));
vi.mock("@/lib/mailing/proveedor", () => ({ enviarCorreoTransaccional: async () => ({ ok: true }) }));
vi.mock("@/lib/mailing/plantillaBase", () => ({ envolverHtmlBase: (s: string) => s }));

import { cambiarBoletaAFactura, continuarCambioBoletaFactura, emitirFacturaDeVentas, emitirFacturasAutomaticas, validarCambioBoleta } from "./facturacion";

const venta = (id: string, extra: Partial<Venta> = {}): Venta =>
  ({ id, clienteId: "c1", patente: "ABCD12", nombre: "", plan: "", precio: 19990, tipo: "Promo 4 Lavados", fecha: "2026-10-08T12:00:00Z", ...extra }) as Venta;
const cliente = (id: string, extra: Partial<Cliente> = {}): Cliente =>
  ({ id, nombre: "X", patente: "ABCD12", rut: "76.535.951-1", razonSocial: "TASVIP", giro: "Transporte", direccion: "Calle 1, Temuco", tipoDocumento: "Factura", email: "a@b.cl", ...extra }) as Cliente;

const idsEmitidos = () => (emitirFactura.mock.calls as unknown as [Venta[]][]).map(([vs]) => vs.map((v) => v.id));

beforeEach(() => {
  db.ventas = [];
  db.clientes = [cliente("c1"), cliente("c2", { tipoDocumento: "Boleta" })];
  db.reservadas = new Set();
  emitirFactura.mockClear();
});

describe("emitirFacturasAutomaticas", () => {
  it("factura en una sola las ventas pagadas de un cliente con Factura en su ficha", async () => {
    db.ventas = [venta("a"), venta("b", { estadoPago: "pagado" })];
    await emitirFacturasAutomaticas(["a", "b"]);
    expect(idsEmitidos()).toEqual([["a", "b"]]);
  });

  it("no factura boletas, ventas sin monto ni ventas por pagar o con abono", async () => {
    db.ventas = [
      venta("boleta", { clienteId: "c2" }),
      venta("cero", { precio: 0 }),
      venta("pend", { estadoPago: "pendiente" }),
      venta("abono", { estadoPago: "abono50" }),
      // Compra web donde eligió Boleta aunque su ficha diga Factura.
      venta("web-boleta", { tipoDocumento: "Boleta" }),
    ];
    await emitirFacturasAutomaticas(db.ventas.map((v) => v.id));
    expect(emitirFactura).not.toHaveBeenCalled();
  });

  it("una compra web con Factura usa los datos de la venta aunque no tenga cliente", async () => {
    db.ventas = [venta("w", { clienteId: "", tipoDocumento: "Factura", rut: "77.111.222-3", razonSocial: "ACME", giro: "Retail", direccion: "Av 1, Temuco" })];
    await emitirFacturasAutomaticas(["w"]);
    expect(idsEmitidos()).toEqual([["w"]]);
  });

  it("del mesón (soloFicha) ignora los datos de factura que trae la fila y usa los de la ficha", async () => {
    const inventada = { tipoDocumento: "Factura", rut: "99.999.999-9", razonSocial: "AJENA", giro: "X", direccion: "Calle 2, Temuco", email: "yo@malo.cl" } as const;
    // Cliente con Boleta en su ficha: la fila no lo convierte en factura.
    db.ventas = [venta("m", { clienteId: "c2", ...inventada }), venta("sin-cliente", { clienteId: "", ...inventada })];
    await emitirFacturasAutomaticas(["m", "sin-cliente"], { soloFicha: true });
    expect(emitirFactura).not.toHaveBeenCalled();
    // Cliente con Factura en su ficha pero la fila trae OTRO RUT (otra
    // empresa elegida en el mesón): no sale sola ni a la ficha ni a la fila;
    // queda pendiente para el Cierre.
    db.ventas = [venta("f", { ...inventada })];
    await emitirFacturasAutomaticas(["f"], { soloFicha: true });
    expect(emitirFactura).not.toHaveBeenCalled();
  });

  it("del mesón sale sola a la ficha, con su correo, cuando la fila no trae otro RUT", async () => {
    db.ventas = [venta("f", { tipoDocumento: "Factura", rut: "76535951-1", email: "yo@malo.cl" }), venta("g")];
    await emitirFacturasAutomaticas(["f", "g"], { soloFicha: true });
    expect(idsEmitidos()).toEqual([["f", "g"]]);
    const receptor = (emitirFactura.mock.calls as unknown as [Venta[], { rut: string; email?: string }][])[0][1];
    expect(receptor).toMatchObject({ rut: "76.535.951-1", email: "a@b.cl" });
  });

  it("una venta que ya no existe (transacción revertida) no se factura", async () => {
    await emitirFacturasAutomaticas(["fantasma"]);
    expect(emitirFactura).not.toHaveBeenCalled();
  });
});

describe("emitirFacturaDeVentas", () => {
  it("dos emisiones de la misma venta a la vez sacan una sola factura", async () => {
    db.ventas = [venta("a")];
    const [r1, r2] = await Promise.all([emitirFacturaDeVentas(["a"]), emitirFacturaDeVentas(["a"])]);
    expect(emitirFactura).toHaveBeenCalledTimes(1);
    expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
  });

  it("si SimpleFactura la rechaza, la venta vuelve a quedar pendiente", async () => {
    db.ventas = [venta("a")];
    emitirFactura.mockRejectedValueOnce(new ErrorFactura("sin folios", "rechazo"));
    expect((await emitirFacturaDeVentas(["a"])).ok).toBe(false);
    expect(db.reservadas.has("a")).toBe(false);
  });

  it("si no se sabe si salió (timeout), la venta sigue reservada para no duplicarla", async () => {
    db.ventas = [venta("a")];
    emitirFactura.mockRejectedValueOnce(new ErrorFactura("no respondió", "incierto"));
    const r = await emitirFacturaDeVentas(["a"]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.motivo).toBe("incierto");
    expect(db.reservadas.has("a")).toBe(true);
  });
});

describe("reintento de la factura automática", () => {
  it("reintenta lo transitorio y emite al segundo intento", async () => {
    vi.useFakeTimers();
    db.ventas = [venta("a")];
    emitirFactura.mockRejectedValueOnce(new ErrorFactura("sin token", "transitorio"));
    const p = emitirFacturasAutomaticas(["a"]);
    await vi.runAllTimersAsync();
    await p;
    vi.useRealTimers();
    expect(emitirFactura).toHaveBeenCalledTimes(2);
  });

  it("no reintenta un resultado incierto", async () => {
    db.ventas = [venta("a")];
    emitirFactura.mockRejectedValueOnce(new ErrorFactura("timeout", "incierto"));
    await emitirFacturasAutomaticas(["a"]);
    expect(emitirFactura).toHaveBeenCalledTimes(1);
  });
});

describe("cambio de boleta a factura", () => {
  const datos = { boletaFolio: 5501, boletaFecha: "2026-12-10", monto: 15990, rut: "76.535.951-1", razonSocial: "TASVIP", giro: "Transporte", direccion: "Calle 1" };
  beforeEach(() => {
    cambios.clear();
    emitirNotaCreditoBoleta.mockReset().mockResolvedValue(900);
    emitirFacturaDeBoleta.mockReset().mockResolvedValue(901);
  });

  it("valida folio, fecha, monto, RUT y datos de la empresa", () => {
    expect(validarCambioBoleta(datos, "2026-12-16").ok).toBe(true);
    expect(validarCambioBoleta({ ...datos, boletaFolio: 0 }, "2026-12-16").ok).toBe(false);
    expect(validarCambioBoleta({ ...datos, boletaFecha: "2026-12-20" }, "2026-12-16").ok).toBe(false);
    expect(validarCambioBoleta({ ...datos, monto: 10.5 }, "2026-12-16").ok).toBe(false);
    expect(validarCambioBoleta({ ...datos, rut: "abc" }, "2026-12-16").ok).toBe(false);
    expect(validarCambioBoleta({ ...datos, giro: " " }, "2026-12-16").ok).toBe(false);
  });

  it("emite la nota de crédito y después la factura, y no deja cambiar dos veces la misma boleta", async () => {
    const r = await cambiarBoletaAFactura(datos, "Ana");
    expect(r.ok && [r.cambio.notaCreditoFolio, r.cambio.facturaFolio]).toEqual([900, 901]);
    expect((await cambiarBoletaAFactura(datos, "Ana")).ok).toBe(false);
    expect(emitirNotaCreditoBoleta).toHaveBeenCalledTimes(1);
  });

  it("si la nota de crédito se rechaza no queda registro y no se factura", async () => {
    emitirNotaCreditoBoleta.mockRejectedValueOnce(new ErrorFactura("sin folios", "rechazo"));
    expect((await cambiarBoletaAFactura(datos, "Ana")).ok).toBe(false);
    expect(cambios.size).toBe(0);
    expect(emitirFacturaDeBoleta).not.toHaveBeenCalled();
  });

  it("si la nota de crédito queda incierta, no se libera ni se factura", async () => {
    emitirNotaCreditoBoleta.mockRejectedValueOnce(new ErrorFactura("timeout", "incierto"));
    const r = await cambiarBoletaAFactura(datos, "Ana");
    expect(!r.ok && r.cambio?.notaCreditoFolio).toBe(0);
    expect(emitirFacturaDeBoleta).not.toHaveBeenCalled();
    expect((await cambiarBoletaAFactura(datos, "Ana")).ok).toBe(false);
  });

  it("si la factura se rechaza, queda la nota y se puede reintentar solo la factura", async () => {
    emitirFacturaDeBoleta.mockRejectedValueOnce(new ErrorFactura("giro inválido", "rechazo"));
    const r = await cambiarBoletaAFactura(datos, "Ana");
    expect(r.ok).toBe(false);
    const id = r.cambio!.id;
    expect(cambios.get(id)).toMatchObject({ notaCreditoFolio: 900, facturaFolio: undefined });
    const r2 = await continuarCambioBoletaFactura(id, { ...datos, giro: "Transporte de carga" }, "2026-12-16");
    expect(r2.ok && [r2.cambio.facturaFolio, r2.cambio.giro]).toEqual([901, "Transporte de carga"]);
    expect(cambios.get(id)?.giro).toBe("Transporte de carga");
    expect(emitirNotaCreditoBoleta).toHaveBeenCalledTimes(1);
    expect((await continuarCambioBoletaFactura(id)).ok).toBe(false);
  });
});
