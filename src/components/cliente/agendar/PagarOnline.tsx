"use client";

import { useEffect, useState } from "react";
import { DESCUENTO_PAGO_ONLINE } from "@/lib/agendaWeb";
import { fmtCLP } from "@/lib/helpers";
import { redirigirAWebpay } from "@/lib/webpayClient";
import { CamposDocumento } from "@/components/cliente/pagarForm/CamposDocumento";
import { useDatosDocumento } from "@/components/cliente/pagarForm/useDatosDocumento";
import type { AgendaServicio } from "./useAgendarServicio";
import css from "./AgendarPorPantallas.module.css";

/** Pago online opcional de la hora recién agendada, con descuento (pedido del
 * dueño, 19-dic-2026). Si no paga acá, o el pago no resulta, la hora sigue en
 * pie y se paga completa en el local. */
export default function PagarOnline({ reservada }: { reservada: NonNullable<AgendaServicio["reservada"]> }) {
  const { precio, precioOnline, tokenPago } = reservada;
  const doc = useDatosDocumento();
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");

  // Con "atrás" desde Webpay el navegador puede devolver la página tal como
  // quedó, con el botón apagado.
  useEffect(() => {
    const alMostrar = () => setEnviando(false);
    window.addEventListener("pageshow", alMostrar);
    return () => window.removeEventListener("pageshow", alMostrar);
  }, []);

  async function pagar() {
    const datos = doc.validar();
    setErr("");
    if (!datos) return;
    setEnviando(true);
    try {
      const res = await fetch("/api/pagos/webpay/crear-cita", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...datos, token: tokenPago }),
      });
      const data = await res.json();
      if (res.ok) return redirigirAWebpay(data.url, data.token);
      setErr(data.error || "No pudimos abrir el pago");
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
    }
    setEnviando(false);
  }

  const mensaje = doc.error || err;
  return (
    <section className={css.pagar}>
      <h2 className={css.pregunta}>Paga online ahora con {DESCUENTO_PAGO_ONLINE}% de descuento</h2>
      <p>Es opcional: si prefieres, pagas en el local.</p>
      <dl className={css.resumen}>
        <div>
          <dt>Descuento ({DESCUENTO_PAGO_ONLINE}%)</dt>
          <dd>−{fmtCLP(precio - precioOnline)}</dd>
        </div>
        <div className={css.total}>
          <dt>Total online</dt>
          <dd>{fmtCLP(precioOnline)}</dd>
        </div>
      </dl>
      <CamposDocumento d={doc} />
      {mensaje && (
        <div className="err" role="alert">
          {mensaje}
        </div>
      )}
      <button type="button" className={`btn ${css.avanzar}`} onClick={pagar} disabled={enviando}>
        {enviando ? "Abriendo Webpay..." : `Pagar ${fmtCLP(precioOnline)} online`}
      </button>
    </section>
  );
}
