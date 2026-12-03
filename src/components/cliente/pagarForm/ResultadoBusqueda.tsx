"use client";

import { useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { PASES_INCLUIDOS_X3, PASES_INCLUIDOS_X5, PLAN_X3, PLAN_X5, type PlanOneclick, fmtCLP, fmtVencimiento } from "@/lib/helpers";
import { AvisoPasaAX5 } from "@/components/cliente/AvisoPasaAX5";
import { BOTON_PLAN } from "@/components/cliente/planEstilo";
import type { PreciosPublicos } from "@/components/cliente/types";
import { CampoCelular } from "./CampoCelular";
import { precioDelPlan } from "./precioPlan";
import type { usePagarForm } from "./usePagarForm";

type Props = Pick<
  ReturnType<typeof usePagarForm>,
  "resultado" | "email" | "setEmail" | "telefono" | "setTelefono" | "inscribiendo" | "activarAutomatica"
> & {
  precios: PreciosPublicos;
  // El plan elegido vive en quien monta esto (ver planDePartida): la tarjeta
  // del checkout muestra arriba su precio y sus lavados.
  plan: PlanOneclick;
  setPlan: (plan: PlanOneclick) => void;
  // Error de la inscripción, junto al botón. /pagar sin ?item= no lo pasa
  // porque ya lo muestra bajo el campo de la patente.
  err?: string;
};

// Todo lo que aparece después de buscar una patente: el estado del plan (o
// "no encontrado") y la inscripción de la tarjeta, que es la única forma de
// contratar o renovar el plan por web — el plan no se cobra por Webpay (ver
// TIPOS_VALIDOS en /api/pagos/webpay/crear), Webpay queda para el lavado
// único, la zona de aspirado y los servicios de detailing.
export function ResultadoBusqueda(p: Props) {
  const [aceptaPoliticas, setAceptaPoliticas] = useState(false);
  const r = p.resultado;
  if (!r) return null;
  // X5 o X3 (nov-2026): el cliente elige qué plan cobra la tarjeta.
  const planElegido = p.plan;
  const esX3 = planElegido === PLAN_X3;
  const { mensual: precioAutoMensual, ahora: precioAuto, promoPrimerMes, descuentoCupon } = precioDelPlan(p.precios, r, planElegido);
  const opciones = [
    { plan: PLAN_X5, pases: PASES_INCLUIDOS_X5 },
    { plan: PLAN_X3, pases: PASES_INCLUIDOS_X3 },
  ] as const;

  return (
    <div>
      {r.encontrado ? (
        <>
          <div className="result-head">
            <strong>{r.nombre}</strong>
            {r.estado && <span className={`status-pill ${r.estado.cls}`}>{r.estado.label}</span>}
          </div>
          <div className="info-grid">
            <div>
              <div className="k">Plan</div>
              <div className="v">{r.plan || "Sin plan"}</div>
            </div>
            {r.vencimiento && (
              <div>
                <div className="k">Válido hasta (incluido)</div>
                <div className="v">{fmtVencimiento(r.vencimiento)}</div>
              </div>
            )}
          </div>
          {!esX3 && <AvisoPasaAX5 plan={r.plan} vencimiento={r.estado?.cls !== "bad" ? r.vencimiento : null} />}
          {/* El precio del primer cobro ya viene rebajado desde
              /api/pagos/estado: esto solo explica de dónde sale, para que no se
              lea como un error. Atado a promoPrimerMes porque el cupón solo
              rebaja ese primer cobro — se quema ahí (ver cobrarSuscripcion) y
              los meses siguientes vuelven al precio de lista. */}
          {!!descuentoCupon && promoPrimerMes && (
            <div className="hint" style={{ textAlign: "left", color: "var(--green)", fontSize: 13, marginTop: 12 }}>
              Tienes un descuento de {fmtCLP(descuentoCupon)} para esta patente — ya está aplicado en el precio.
            </div>
          )}
        </>
      ) : (
        <p className="m-0 text-sm text-neutral-600">No encontramos un cliente con esa patente. Puedes contratar el plan inscribiendo tu tarjeta.</p>
      )}

      {/* Elección del plan que cobra la tarjeta: mismo producto, distinta
          cantidad de lavados Full Túnel por mes. */}
      <div role="radiogroup" aria-label="Plan" className="mt-4 grid grid-cols-2 gap-2">
        {opciones.map((o) => {
          const activo = planElegido === o.plan;
          return (
            <button
              key={o.plan}
              type="button"
              role="radio"
              aria-checked={activo}
              onClick={() => p.setPlan(o.plan)}
              className={`cursor-pointer rounded-xl border-2 p-3 text-left text-neutral-900 transition-colors ${
                activo ? "border-[#E5AE00] bg-[#FFF8E1]" : "border-neutral-200 bg-white"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <strong>{o.plan}</strong>
                {activo ? (
                  <CheckCircle2 className="size-4 shrink-0 text-[#B58500]" aria-hidden="true" />
                ) : (
                  <Circle className="size-4 shrink-0 text-neutral-300" aria-hidden="true" />
                )}
              </span>
              <span className="mt-1 block text-[13px] text-neutral-600">{o.pases} lavados Full Túnel al mes</span>
              <span className="mt-1 block text-sm font-semibold">{fmtCLP(precioDelPlan(p.precios, r, o.plan).mensual)}/mes</span>
            </button>
          );
        })}
      </div>

      <div className="field" style={{ marginTop: 16 }}>
        <label htmlFor="email-plan">Email (para confirmar la inscripción de tu tarjeta)</label>
        <input
          id="email-plan"
          type="email"
          name="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          value={p.email}
          onChange={(e) => p.setEmail(e.target.value)}
          placeholder="tu@email.cl"
        />
      </div>
      <CampoCelular value={p.telefono} onChange={p.setTelefono} />
      {(promoPrimerMes || r.ticketReactivacion) && (
        <div className="hint" style={{ textAlign: "left", color: "var(--green)", fontSize: 13, marginTop: 8 }}>
          {promoPrimerMes && (
            <>
              Pagas {fmtCLP(precioAuto)} el primer mes; desde el próximo, {fmtCLP(precioAutoMensual)}/mes.{" "}
            </>
          )}
          {r.ticketReactivacion && <>Además te regalamos 1 lavado full túnel gratis por registrar tu tarjeta.</>}
        </div>
      )}
      {/* El botón dice qué se está contratando, y apretarlo ES la aceptación
          del cliente del ilimitado viejo a pasarse al X5 (ver
          requiereValidacionX5 y su registro en /api/pagos/oneclick/inscribir).
          Por eso al cliente legacy no le puede decir "renovación": lo que
          firma acá es un producto distinto del que tenía. */}
      {/* La aceptación se registra en /inscripcion/retorno, con la
          inscripción ya confirmada por Transbank (ver aceptoX5En ahí). */}
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-left text-[13px] leading-snug text-neutral-600">
        <input
          type="checkbox"
          checked={aceptaPoliticas}
          onChange={(e) => setAceptaPoliticas(e.target.checked)}
          className="mt-0.5 size-[18px] shrink-0 accent-[#E5AE00]"
        />
        <span>
          Acepto las{" "}
          <a href="/politicas" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>
            Políticas de Funcionamiento y Garantía
          </a>{" "}
          y que el plan se cobre automáticamente cada mes en esta tarjeta hasta que lo cancele.
        </span>
      </label>
      {p.err && (
        <div className="err" role="alert">
          {p.err}
        </div>
      )}
      <button
        type="button"
        className={`${BOTON_PLAN} mt-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`}
        onClick={() => p.activarAutomatica(planElegido)}
        disabled={p.inscribiendo || !aceptaPoliticas}
      >
        {p.inscribiendo
          ? "Redirigiendo..."
          : // Contratar el X5 desde el ilimitado viejo, o un plan distinto del
            // que tiene, es otro producto: el botón lo nombra.
            r.requiereValidacionX5 || (r.plan || "") !== planElegido
            ? `Contratar ${planElegido} — ${fmtCLP(precioAuto)}${promoPrimerMes ? " el primer mes" : "/mes"}`
            : `Activar renovación automática — ${fmtCLP(precioAuto)}${promoPrimerMes ? " el primer mes" : "/mes"}`}
      </button>
      <p className="m-0 mt-3 text-center text-xs text-neutral-500">En el paso siguiente registras tu tarjeta en Transbank.</p>
    </div>
  );
}
