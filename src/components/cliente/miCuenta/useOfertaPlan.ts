"use client";

import { useState, useRef } from "react";
import { redirigirAWebpay } from "@/lib/webpayClient";
import type { IdPromoLavados } from "@/lib/helpers";

export type TipoOfertaPlan = "renovacion_temprana" | "reactivacion" | "contratacion" | "contratacion_x3";

// "renovacion" no es una promoción de cuenta: es el único plan que todavía se
// paga por Webpay (ver TIPOS_VALIDOS en /api/pagos/webpay/crear) — el plan
// vencido que quedó fuera de todos los tramos de reactivación (ver
// OfertaPlan.pagoVencido). Las 3 promociones se cobran contra la tarjeta
// inscrita, nunca por Webpay.
// "lavado_unico" es la alternativa sin compromiso de la tarjeta de contratación
// (ver OfertaPlan.contratacion), y los packs de 2 y 4 lavados
// (OfertaPlan.contratacion.packs) van al lado: con tarjeta guardada se cobran de
// un toque contra ella (comprarTicket); sin tarjeta, por Webpay como cualquier
// ítem de /pagar. El cupón de descuento de la patente se le resta al lavado en
// los dos caminos (ver /api/pagos/webpay/crear y cobrarCompraOneclick).
// "upgrade_pack" (OfertaPlan.upgradePack) y "upgrade_descuento"
// (OfertaPlan.upgradeDescuento) siguen siempre por Webpay.
// "lavado_adicional": el lavado aparte del que ya usó los de su plan (Webpay).
type TipoWebpay = "renovacion" | "lavado_unico" | "upgrade_pack" | "upgrade_descuento" | "lavado_adicional" | IdPromoLavados;
type TipoCobro = TipoOfertaPlan | TipoWebpay;
/** Tickets que, con tarjeta guardada, se cobran de un toque contra ella (ver
 * /api/cliente/mi-cuenta/comprar-oneclick) en vez de ir a Webpay. */
export type TipoCompraTicket = "lavado_unico" | IdPromoLavados;
export type TipoConfirmable = TipoOfertaPlan | TipoCompraTicket;
export const esCompraTicket = (tipo: TipoConfirmable): tipo is TipoCompraTicket =>
  tipo === "lavado_unico" || tipo === "promo_2_lavados" || tipo === "promo_5_lavados";

export interface TarjetaGuardada {
  cardTipo: string | null;
  cardUltimosDigitos: string | null;
  /** Guardada al comprar tickets: sirve para pagar de un toque, pero NO
   * renueva el plan sola. Pagar un plan con ella la vuelve de renovación. */
  soloCompras?: boolean;
  /** En pausa por el candado del X5: sirve para pagar el plan (cobrar-oferta
   * la despausa) pero no para una compra de un toque, que exige "activa". */
  pausadaX5?: boolean;
}

/**
 * Cobra una de las promociones de plan que ofrece VehiculoCard (ver
 * @/lib/helpers/ofertasPlan). El plan solo se paga con tarjeta inscrita
 * (Oneclick), nunca por Webpay: si la patente ya tiene una activa (`tarjeta`)
 * se pide confirmación y se cobra directo contra ella vía
 * /api/cliente/mi-cuenta/cobrar-oferta; si no tiene, `onSinTarjeta` manda a
 * inscribir una y ese mismo retorno hace el primer cobro con el precio de la
 * promoción (ver promoPrimerCobroOneclick).
 */
export function useOfertaPlan(
  patente: string,
  tarjeta: TarjetaGuardada | null,
  onCobrado: () => void,
  onSinTarjeta: (tipo: TipoOfertaPlan) => void
) {
  const [pagando, setPagando] = useState<TipoCobro | null>(null);
  const [confirmando, setConfirmando] = useState<TipoConfirmable | null>(null);
  const [err, setErr] = useState("");
  // Distingue "la tarjeta guardada fue rechazada" de cualquier otro error
  // (sin conexión, promoción vencida, etc.): VehiculoCard lo usa para
  // cambiarle el texto al botón de cobro y para ofrecer inscribir otra
  // tarjeta, que es la única salida cuando la guardada no pasa.
  const [rechazada, setRechazada] = useState(false);
  const cobrandoRef = useRef(false);

  // Lo que no es una promoción de plan (ver TipoCobro): las promociones de
  // plan no pasan por Webpay.
  async function pagarWebpay(tipo: TipoWebpay) {
    setErr("");
    setPagando(tipo);
    try {
      const res = await fetch("/api/pagos/webpay/crear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente, items: [{ tipo }] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo iniciar el pago");
        setPagando(null);
        return;
      }
      redirigirAWebpay(data.url, data.token);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
      setPagando(null);
    }
  }

  function pedir(tipo: TipoOfertaPlan) {
    setErr("");
    setRechazada(false);
    if (tarjeta) {
      setConfirmando(tipo);
    } else {
      onSinTarjeta(tipo);
    }
  }

  // Lavado o pack: con tarjeta guardada se confirma y se cobra de un toque;
  // sin tarjeta, Webpay como siempre (no se inscribe nada por comprar tickets).
  function comprarTicket(tipo: TipoCompraTicket) {
    setErr("");
    setRechazada(false);
    if (tarjeta && !tarjeta.pausadaX5) {
      setConfirmando(tipo);
    } else {
      void pagarWebpay(tipo);
    }
  }

  // Igual que QuitarVehiculo/SolicitudCambioPatente: si el cobro falla, el
  // modal se queda abierto mostrando el error (no se cierra solo) — el
  // cliente puede reintentar o cancelar. Solo se cierra al confirmar bien.
  async function confirmarConTarjeta() {
    // El botón se deshabilita recién al volver a dibujar: en un celular lento
    // un doble toque alcanzaba a mandar dos cobros.
    if (!confirmando || cobrandoRef.current) return;
    cobrandoRef.current = true;
    try {
      await cobrarConfirmado(confirmando);
    } finally {
      cobrandoRef.current = false;
    }
  }

  async function cobrarConfirmado(tipo: TipoConfirmable) {
    setErr("");
    setRechazada(false);
    setPagando(tipo);
    try {
      const res = await fetch(esCompraTicket(tipo) ? "/api/cliente/mi-cuenta/comprar-oneclick" : "/api/cliente/mi-cuenta/cobrar-oferta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente, tipo }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo cobrar la tarjeta");
        setPagando(null);
        return;
      }
      if (data.estado === "rechazada") {
        setErr("La tarjeta fue rechazada. Puedes reintentar o inscribir otra tarjeta.");
        setRechazada(true);
        setPagando(null);
        return;
      }
      setPagando(null);
      setConfirmando(null);
      onCobrado();
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
      setPagando(null);
    }
  }

  function cancelarConfirmacion() {
    setConfirmando(null);
    setErr("");
    setRechazada(false);
  }

  return {
    pagando,
    confirmando,
    err,
    rechazada,
    pedir,
    cancelarConfirmacion,
    confirmarConTarjeta,
    pagarPlanVencido: () => pagarWebpay("renovacion"),
    comprarLavadoUnico: () => comprarTicket("lavado_unico"),
    comprarUpgradePack: () => pagarWebpay("upgrade_pack"),
    comprarUpgradeDescuento: () => pagarWebpay("upgrade_descuento"),
    comprarPackLavados: (id: IdPromoLavados) => comprarTicket(id),
    comprarLavadoAdicional: () => pagarWebpay("lavado_adicional"),
    // Salida cuando la tarjeta guardada rechaza un lavado o pack: pagarlo con
    // otra por Webpay (los tickets no necesitan inscribir tarjeta).
    pagarTicketConWebpay: (tipo: TipoCompraTicket) => {
      setConfirmando(null);
      void pagarWebpay(tipo);
    },
  };
}
