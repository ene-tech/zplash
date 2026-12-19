"use client";

import { useEffect, useState } from "react";
import { Russo_One } from "next/font/google";
import * as PricingCard from "@/components/ui/pricing-card";
import { fmtCLP } from "@/lib/helpers";
import { cn } from "@/lib/utils";

// Cabecera de la tarjeta dorada de /sorteo. Cuando una persona nueva termina
// la inscripción, RegistroSorteo avisa con el evento SORTEO_LISTO_EVENTO y el
// título pasa a celebrar el descuento de primera vez y la línea de abajo a
// "¡Ya estás participando!".

export const SORTEO_LISTO_EVENTO = "sorteo:listo";
export type SorteoListoDetalle = { descuento: number | null };

// Misma letra que el número grande del Plan X5 (NumeroLavados en planVisual).
const russo = Russo_One({ weight: "400", subsets: ["latin"], display: "swap" });

export default function CabeceraSorteo({ premio, ganadores, fechaCorta }: { premio: string; ganadores: number; fechaCorta: string }) {
  const [listo, setListo] = useState<SorteoListoDetalle | null>(null);

  useEffect(() => {
    const alTerminar = (e: Event) => setListo((e as CustomEvent<SorteoListoDetalle>).detail);
    window.addEventListener(SORTEO_LISTO_EVENTO, alTerminar);
    return () => window.removeEventListener(SORTEO_LISTO_EVENTO, alTerminar);
  }, []);

  const descuento = listo?.descuento ?? null;

  return (
    <>
      <PricingCard.Plan className="mb-6 flex-col items-start justify-start gap-3">
        <h1
          className={cn(
            russo.className,
            "m-0 mt-1 block -skew-x-12 leading-[0.95] font-normal text-neutral-950",
            descuento ? "text-[34px]" : "text-[44px]",
          )}
          style={{ ...russo.style, textShadow: "-3px 2px 0 #FFC72C" }}
        >
          {descuento ? `¡Ya ganaste ${fmtCLP(descuento)} para tu próximo Lavado Full Túnel!` : `¡Sorteamos ${premio}!`}
        </h1>
      </PricingCard.Plan>
      <PricingCard.Badge className="relative -mt-3 mb-4 inline-block max-w-full border-[#E5AE00] bg-[#FFC72C] font-semibold whitespace-nowrap text-neutral-900">
        GRATIS · SIN COMPRA
      </PricingCard.Badge>
      {listo ? (
        <p className="m-0 mb-1 text-2xl leading-tight font-bold text-[var(--green)]">¡Ya estás participando!</p>
      ) : (
        <p className="m-0 mb-1 text-2xl leading-tight font-bold text-neutral-900">¡Regístrate gratis y participa!</p>
      )}
      <p className="m-0 text-[13px] font-semibold text-[#8A6500]">
        {ganadores} ganadores · {fechaCorta}
      </p>
    </>
  );
}
