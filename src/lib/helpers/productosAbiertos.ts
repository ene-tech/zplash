import type { Precios } from "@/types";
import { PROMOS_LAVADOS, precioLavadoUnicoWeb, precioPromoLavados } from "./precios";

/**
 * Lo que se compra en Mi Cuenta → Comprar con la patente "Abierto" elegida
 * (dic-2026): tickets sin patente, del correo de la sesión, para usarlos en
 * cualquier auto o regalarlos / asignarlos desde Mis tickets. Mismo precio que
 * el lavado único web y que las promos de 2 y 4 lavados, pero sin atarlos a
 * una patente. Se pagan por /api/pagos/webpay/crear-empresa (item
 * "pack_abierto") y los emite aplicarPagoPackEmpresa, igual que el Pack de
 * Tickets 10/+.
 *
 * El `nombreLote` no puede ser una clave de KEYS_PROMOS_LAVADOS: esos lotes se
 * buscan por patente y no se pueden reasignar (ver esTicketGestionable).
 */
export const PRODUCTOS_ABIERTOS = {
  lavado: { nombreLote: "Lavado Full Túnel", tickets: 1, dias: 30 },
  promo_2_lavados: { nombreLote: "2 Lavados Full Túnel", tickets: 2, dias: PROMOS_LAVADOS.promo_2_lavados.dias },
  promo_5_lavados: { nombreLote: "4 Lavados Full Túnel", tickets: 4, dias: PROMOS_LAVADOS.promo_5_lavados.dias },
} as const;
export type IdProductoAbierto = keyof typeof PRODUCTOS_ABIERTOS;
export const IDS_PRODUCTOS_ABIERTOS = Object.keys(PRODUCTOS_ABIERTOS) as IdProductoAbierto[];
export const esIdProductoAbierto = (v: unknown): v is IdProductoAbierto => typeof v === "string" && Object.hasOwn(PRODUCTOS_ABIERTOS, v);
/** Días de vigencia desde la compra de un lote "pack_abierto", por su nombre.
 * Los de la promo son los mismos que para una patente: sin esto valdrían lo
 * del Pack de Tickets (vigenciaDiasPackEmpresa, 365 días). */
export function diasProductoAbierto(nombreLote: string | null | undefined): number | null {
  return IDS_PRODUCTOS_ABIERTOS.map((id) => PRODUCTOS_ABIERTOS[id]).find((p) => p.nombreLote === nombreLote)?.dias ?? null;
}
/** El lote de 1 ticket: el único 1/1 que el dueño puede regalar o configurar. */
export const LOTE_LAVADO_ABIERTO = PRODUCTOS_ABIERTOS.lavado.nombreLote;

/** Precio total del producto. 0 = apagado (la promo está en $0 en Configuración). */
export function precioProductoAbierto(precios: Precios, id: IdProductoAbierto): number {
  return id === "lavado" ? precioLavadoUnicoWeb(precios) : precioPromoLavados(precios, id);
}
