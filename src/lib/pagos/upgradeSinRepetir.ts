import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, pagosWebpay, pagosWebpayItems } from "@/db/schema";
import { conCandadoUpgrade } from "@/lib/dataAccess/ventas";
import { upgradeYaComprado } from "@/lib/helpers";
import { webpayTransaction } from "@/lib/transbank";

export const UPGRADE_REPETIDO = "upgrade-repetido";

/**
 * Corre `confirmar` (el commit de Transbank y todo lo que le sigue) salvo que
 * la orden traiga un upgrade del lavado único y ese lavado ya lo tenga: lo pagó
 * en otra pestaña, o en el mesón, mientras estaba en la página de Transbank.
 * webpay/crear ya lo revisa, pero dos pagos abiertos a la vez pasan los dos.
 *
 * Ahí devuelve UPGRADE_REPETIDO sin confirmar, y sin confirmar no hay cargo:
 * Transbank autoriza la tarjeta recién en el commit (probado en integración el
 * 20-dic-2026: la pagada sin commit sigue INITIALIZED, sin código de
 * autorización). La orden queda "anulada" ahí mismo, para que nadie la confirme
 * después: un lavado nuevo del cliente la volvería a dejar cobrable cuando ya se
 * le dijo que no se cobró.
 *
 * El candado se sostiene durante toda la confirmación, para que dos retornos
 * simultáneos no pasen los dos la revisión.
 */
export async function conUpgradeSinRepetir<T>(buyOrder: string, confirmar: () => Promise<T>): Promise<T | typeof UPGRADE_REPETIDO> {
  const db = getDb();
  const [ficha] = await db
    .select({ id: clientes.id })
    .from(pagosWebpayItems)
    .innerJoin(pagosWebpay, eq(pagosWebpay.buyOrder, pagosWebpayItems.buyOrder))
    .innerJoin(clientes, eq(clientes.patente, pagosWebpay.patente))
    .where(and(eq(pagosWebpayItems.buyOrder, buyOrder), inArray(pagosWebpayItems.tipo, ["upgrade_pack", "upgrade_descuento"])))
    .limit(1);
  if (!ficha) return confirmar();
  return conCandadoUpgrade(ficha.id, async (ventasCliente) => {
    if (!upgradeYaComprado(ventasCliente, ficha.id)) return confirmar();
    // La venta que se encontró puede ser la de ESTA orden: el mismo retorno
    // llegó dos veces y el primero terminó mientras este esperaba el candado.
    const [pago] = await db.select({ estado: pagosWebpay.estado, token: pagosWebpay.token }).from(pagosWebpay).where(eq(pagosWebpay.buyOrder, buyOrder)).limit(1);
    if (pago?.estado !== "iniciada") return confirmar();
    console.error("Pago Webpay de un upgrade que este lavado ya tiene: no se confirma ni se cobra", buyOrder);
    // Solo si Transbank dice que no hay cargo. Si ya está cobrada (un retorno
    // anterior la confirmó y se perdió la escritura), o no contesta, sigue
    // "iniciada" y la resuelve /api/pagos/webpay/conciliar.
    try {
      const st = await webpayTransaction().status(pago.token as string);
      if (st?.status === "INITIALIZED") {
        await db
          .update(pagosWebpay)
          .set({ estado: "anulada", actualizadoEn: new Date().toISOString() })
          .where(and(eq(pagosWebpay.buyOrder, buyOrder), eq(pagosWebpay.estado, "iniciada")));
      }
    } catch (error) {
      console.error("No se pudo cerrar el pago repetido: lo hace la conciliación", buyOrder, error);
    }
    return UPGRADE_REPETIDO;
  });
}
