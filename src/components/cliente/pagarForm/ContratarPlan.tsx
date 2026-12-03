"use client";

import { useState } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import * as PricingCard from "@/components/ui/pricing-card";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import Patente from "@/components/cliente/Patente";
import { BOTON_PLAN, incluyePlan } from "@/components/cliente/planEstilo";
import { FondoPlan, NumeroLavados } from "@/components/cliente/planVisual";
import type { PreciosPublicos } from "@/components/cliente/types";
import { PASES_INCLUIDOS_X3, PASES_INCLUIDOS_X5, PLAN_X3, type PlanOneclick, fmtCLP, isValidPatente, normPlate } from "@/lib/helpers";
import { ResultadoBusqueda } from "./ResultadoBusqueda";
import { planDePartida, precioDelPlan } from "./precioPlan";
import type { usePagarForm } from "./usePagarForm";

// Checkout del plan (/pagar?item=plan y ?item=plan_x3) con la gráfica de su
// landing (ver PlanLanding): una sola tarjeta que parte pidiendo la patente y,
// una vez buscada, sigue con los datos y el botón que lleva a Transbank.
export function ContratarPlan({
  r,
  precios,
  children,
}: {
  r: ReturnType<typeof usePagarForm>;
  precios: PreciosPublicos;
  /** Lo que va bajo la tarjeta, sobre el mismo fondo (la promo de tickets). */
  children?: React.ReactNode;
}) {
  const [elegido, setElegido] = useState<PlanOneclick | null>(null);
  // "Cambiar patente" vuelve a mostrar el campo y esconde lo ya buscado: así no
  // se puede contratar una patente mirando el precio de otra.
  const [cambiando, setCambiando] = useState(false);
  const resultado = cambiando ? null : r.resultado;

  const plan = elegido ?? planDePartida(r.item, resultado);
  const esX3 = plan === PLAN_X3;
  const lavados = esX3 ? PASES_INCLUIDOS_X3 : PASES_INCLUIDOS_X5;
  const precio = precioDelPlan(precios, resultado, plan);

  function buscar() {
    // Con una patente inválida el hook deja el resultado anterior: se sigue
    // mostrando el campo con su error.
    if (isValidPatente(normPlate(r.patente))) {
      setCambiando(false);
      setElegido(null);
    }
    r.buscar();
  }

  return (
    <>
      <ClienteHeader titulo={plan} volverHref={r.item === "plan_x3" ? "/servicios/plan-x3" : "/servicios/plan-mensual"} />

      <main className="relative w-full overflow-hidden">
        <FondoPlan />

        <div className="relative mx-auto flex max-w-md flex-col items-center px-4 pt-8 pb-10">
          <p className="m-0 text-xs font-semibold tracking-[0.18em] text-[#FFC72C] uppercase">Plan mensual</p>
          <h1 className="m-0 mt-2 mb-14 text-center text-3xl font-extrabold tracking-tight text-white">Activa tu {plan}</h1>

          <PricingCard.Card className="max-w-sm border-[#E5AE00] ring-2 ring-[#FFC72C]">
            <PricingCard.Header className="bg-[#FFF8E1]">
              <PricingCard.Plan className="mb-6 items-start justify-start gap-3">
                <NumeroLavados lavados={lavados} />
                <PricingCard.PlanName>
                  <RefreshCw className="text-[#B58500]" aria-hidden="true" />
                  <h2 className="m-0 text-base font-semibold text-neutral-900">{plan}</h2>
                </PricingCard.PlanName>
              </PricingCard.Plan>
              <PricingCard.Price className="mb-1">
                <PricingCard.MainPrice className="text-neutral-900">{fmtCLP(precio.ahora)}</PricingCard.MainPrice>
                <PricingCard.Period>{precio.promoPrimerMes ? "el primer mes" : "/ mes"}</PricingCard.Period>
              </PricingCard.Price>
              <p className="m-0 text-[13px] font-semibold text-[#8A6500]">
                {precio.promoPrimerMes
                  ? `${lavados} lavados al mes · después ${fmtCLP(precio.mensual)} / mes`
                  : `${lavados} lavados al mes · ${fmtCLP(Math.round(precio.mensual / lavados))} c/u`}
              </p>

              {resultado ? (
                <div className="relative mt-4 flex items-center justify-between gap-3 border-t border-[#E5AE00]/50 pt-4">
                  <Patente patente={r.patente} grande />
                  <button
                    type="button"
                    onClick={() => setCambiando(true)}
                    disabled={r.inscribiendo}
                    className="cursor-pointer border-0 bg-transparent p-2 text-sm font-semibold text-[#8A6500] underline underline-offset-4"
                  >
                    Cambiar patente
                  </button>
                </div>
              ) : (
                <form
                  className="relative mt-4 border-t border-[#E5AE00]/50 pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    buscar();
                  }}
                >
                  <label htmlFor="patente-plan" className="mb-2 block text-sm font-semibold text-neutral-900">
                    Patente de tu auto
                  </label>
                  <input
                    id="patente-plan"
                    className="plate-input patente-cl-input"
                    style={{ maxWidth: "none" }}
                    value={r.patente}
                    onChange={(e) => r.setPatente(e.target.value.toUpperCase())}
                    placeholder="AB1234"
                    maxLength={6}
                    autoComplete="off"
                    autoCapitalize="characters"
                  />
                  <div className="err" role="alert">
                    {r.err}
                  </div>
                  <button
                    type="submit"
                    className={`${BOTON_PLAN} mt-3 cursor-pointer disabled:cursor-wait disabled:opacity-60`}
                    disabled={r.buscando}
                  >
                    {r.buscando ? "Buscando..." : "Continuar"}
                  </button>
                </form>
              )}
            </PricingCard.Header>

            <PricingCard.Body className="space-y-4 pt-0">
              {resultado && (
                <ResultadoBusqueda
                  precios={precios}
                  resultado={resultado}
                  plan={plan}
                  setPlan={setElegido}
                  email={r.email}
                  setEmail={r.setEmail}
                  telefono={r.telefono}
                  setTelefono={r.setTelefono}
                  inscribiendo={r.inscribiendo}
                  activarAutomatica={r.activarAutomatica}
                  err={r.err}
                />
              )}
              <PricingCard.Separator>Incluye</PricingCard.Separator>
              <PricingCard.List className="m-0 list-none p-0">
                {incluyePlan(lavados, !esX3).map((x) => (
                  <PricingCard.ListItem key={x} className="text-neutral-600">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#B58500]" aria-hidden="true" />
                    <span>{x}</span>
                  </PricingCard.ListItem>
                ))}
              </PricingCard.List>
            </PricingCard.Body>
          </PricingCard.Card>

          {!cambiando && children}
        </div>
      </main>
    </>
  );
}
