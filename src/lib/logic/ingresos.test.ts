import { afterEach, describe, expect, it, vi } from "vitest";
import { entregarUpgradeDescuento, entregarUpgradePack } from "./ingresos";
import { PROMO_2_LAVADOS_KEY, PROMO_5_LAVADOS_KEY } from "@/lib/helpers";
import type { AppData, Cliente, Venta } from "@/types";

// Los dos upgrades del lavado único cobrados en el MESÓN (ver
// useIngresoActions). Lo que se fija acá es la vigencia: 30 días desde que el
// cliente paga el upgrade, no desde el lavado que lo originó (18-dic-2026,
// antes comprarlo al día siguiente dejaba los tickets con 29 días). La web
// emite los mismos tickets con los mismos helpers desde aplicarRetornoWebpay.

const CLIENTE = { id: "c1", nombre: "Juan", patente: "ab1234", email: "juan@ejemplo.cl", creadoEn: "2026-01-01T00:00:00.000Z" } as Cliente;
const DATA = { cupones: [] } as unknown as AppData;
// El lavado se pagó AYER y el upgrade se cobra hoy: su fecha no entra en la
// vigencia, solo su precio en el valor por ticket.
const LAVADO = { id: "v1", clienteId: "c1", precio: 9990, tipo: "Lavado único", fecha: "2026-01-05T10:00:00.000Z" } as Venta;
const FIN_30_DIAS = "2026-02-06T02:59:59.000Z"; // fin del 5-feb en Chile

describe("upgrades del lavado único en el mesón", () => {
  afterEach(() => vi.useRealTimers());

  it("Promo 4 Lavados: 3 tickets vigentes 30 días desde la compra, sin ingreso", () => {
    vi.useFakeTimers({ now: new Date("2026-01-06T10:00:00.000Z") });
    const patch = entregarUpgradePack(DATA, CLIENTE, LAVADO, 9990, "Op");
    expect(patch.ingresos).toBeUndefined();
    expect(patch.cupones).toHaveLength(3);
    for (const t of patch.cupones!) {
      expect(t.nombreLote).toBe(PROMO_5_LAVADOS_KEY);
      expect(t.fechaCaducidad).toBe(FIN_30_DIAS);
      expect(t.patentesAutorizadas).toEqual(["AB1234"]);
      expect(t.valor).toBe(4995); // (lavado + adicional) / 4
    }
  });

  it("Promo 2 Lavados (lavado con descuento): 2 tickets con la misma vigencia", () => {
    vi.useFakeTimers({ now: new Date("2026-01-06T10:00:00.000Z") });
    const patch = entregarUpgradeDescuento(DATA, CLIENTE, 9990, "Op");
    expect(patch.ingresos).toBeUndefined();
    expect(patch.cupones).toHaveLength(2);
    for (const t of patch.cupones!) {
      expect(t.nombreLote).toBe(PROMO_2_LAVADOS_KEY);
      expect(t.fechaCaducidad).toBe(FIN_30_DIAS);
      expect(t.patentesAutorizadas).toEqual(["AB1234"]);
      expect(t.valor).toBe(4995); // solo el adicional / 2
    }
  });
});
