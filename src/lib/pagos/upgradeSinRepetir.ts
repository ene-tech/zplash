import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, pagosWebpay, pagosWebpayItems } from "@/db/schema";
import { conCandadoUpgrade } from "@/lib/dataAccess/ventas";
import { upgradeYaComprado } from "@/lib/helpers";
import { webpayTransaction } from "@/lib/transbank";

export type ConfirmacionUpgrade<T> =
  | { confirmado: T }
  // "repetido": el lavado ya tiene su upgrade y Transbank asegura que esta orden
  // no se cobró. "en_revision": ya lo tiene, pero esta orden aparece cobrada o
  // Transbank no contestó. "ya_resuelta": otro retorno de la misma orden terminó
  // mientras este esperaba.
  | { sinConfirmar: "repetido" | "en_revision" | "ya_resuelta" };

/**
 * Corre `confirmar` (el commit de Transbank y todo lo que le sigue) salvo que
 * la orden traiga un upgrade del lavado único y ese lavado ya lo tenga: lo pagó
 * en otra pestaña, o en el mesón, mientras estaba en la página de Transbank.
 * webpay/crear ya lo revisa, pero dos pagos abiertos a la vez pasan los dos.
 *
 * Sin confirmar no hay cargo: Transbank autoriza la tarjeta recién en el commit
 * (probado en integración el 20-dic-2026: la pagada sin commit sigue
 * INITIALIZED, sin código de autorización). La orden queda "anulada" ahí mismo,
 * para que nadie la confirme después: un lavado nuevo del cliente la volvería a
 * dejar cobrable cuando ya se le dijo que no se cobró.
 *
 * El candado se sostiene durante toda la confirmación, para que dos retornos
 * simultáneos no pasen los dos la revisión, y con él tomado se relee la orden:
 * confirmar una que ya se resolvió sería cobrarla sin que nadie la aplique.
 */
export async function conUpgradeSinRepetir<T>(buyOrder: string, confirmar: () => Promise<T>): Promise<ConfirmacionUpgrade<T>> {
  const db = getDb();
  const [ficha] = await db
    .select({ id: clientes.id })
    .from(pagosWebpayItems)
    .innerJoin(pagosWebpay, eq(pagosWebpay.buyOrder, pagosWebpayItems.buyOrder))
    .innerJoin(clientes, eq(clientes.patente, pagosWebpay.patente))
    .where(and(eq(pagosWebpayItems.buyOrder, buyOrder), inArray(pagosWebpayItems.tipo, ["upgrade_pack", "upgrade_descuento"])))
    .limit(1);
  if (!ficha) return { confirmado: await confirmar() };

  let hecho: { confirmado: T } | undefined;
  try {
    return await conCandadoUpgrade(ficha.id, async (ventasCliente): Promise<ConfirmacionUpgrade<T>> => {
      const [pago] = await db
        .select({ estado: pagosWebpay.estado, token: pagosWebpay.token })
        .from(pagosWebpay)
        .where(eq(pagosWebpay.buyOrder, buyOrder))
        .limit(1);
      const repetido = !!upgradeYaComprado(ventasCliente, ficha.id);
      if (pago?.estado !== "iniciada") return { sinConfirmar: repetido && pago?.estado === "anulada" ? "repetido" : "ya_resuelta" };
      if (!repetido) return (hecho = { confirmado: await confirmar() });

      console.error("Pago Webpay de un upgrade que este lavado ya tiene: no se confirma", buyOrder);
      const st = await webpayTransaction()
        .status(pago.token as string)
        .catch((error: unknown) => console.error("Transbank no contestó por el pago repetido", buyOrder, error));
      // Cobrada: un retorno anterior la confirmó y se perdió la escritura. La
      // aplica /api/pagos/webpay/conciliar, que es quien mira las "iniciada".
      if (st?.status !== "INITIALIZED") return { sinConfirmar: "en_revision" };
      await db
        .update(pagosWebpay)
        .set({ estado: "anulada", actualizadoEn: new Date().toISOString() })
        .where(and(eq(pagosWebpay.buyOrder, buyOrder), eq(pagosWebpay.estado, "iniciada")));
      return { sinConfirmar: "repetido" };
    });
  } catch (error) {
    // Se cayó la conexión que tenía el candado cuando el pago ya estaba
    // confirmado y aplicado (va por otra): el resultado sigue siendo bueno.
    if (!hecho) throw error;
    console.error("Se soltó mal el candado del upgrade, con el pago ya aplicado", buyOrder, error);
    return hecho;
  }
}
