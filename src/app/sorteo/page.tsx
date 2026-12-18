import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Gift } from "lucide-react";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import FaqAccordion from "@/components/cliente/FaqAccordion";
import RegistroSorteo from "@/components/cliente/RegistroSorteo";
import { Russo_One } from "next/font/google";
import { FondoPlan } from "@/components/cliente/planVisual";
import * as PricingCard from "@/components/ui/pricing-card";
import { cn } from "@/lib/utils";
import { fmtCLP } from "@/lib/helpers";
import {
  SORTEO_CIERRE_TEXTO,
  SORTEO_CUPON_DIAS,
  SORTEO_CUPON_VALOR,
  SORTEO_DIAS_CANJE_TEXTO,
  SORTEO_FECHA_CORTA,
  SORTEO_FECHA_TEXTO,
  SORTEO_GANADORES,
  SORTEO_PREMIO,
  SORTEO_PREMIO_VALIDO_HASTA_TEXTO,
  sorteoAbierto,
} from "@/lib/sorteo/config";

// Landing de la campaña de Meta del sorteo (dic-2026 → 25-ene-2027), con el
// mismo aspecto que la del Plan X5 (PlanLanding): fondo del auto embarrado,
// tarjeta dorada con el número grande y preguntas frecuentes abajo. La
// inscripción la hace @/lib/sorteo/registro.
export const metadata: Metadata = {
  title: `Sorteo de ${SORTEO_PREMIO} | ZPlash`,
  description: `Inscríbete gratis en el sorteo de ${SORTEO_PREMIO} de ZPlash Temuco. Sorteamos el ${SORTEO_FECHA_TEXTO}.`,
};
export const dynamic = "force-dynamic";

// Misma letra que el número grande del Plan X5 (NumeroLavados en planVisual).
const russo = Russo_One({ weight: "400", subsets: ["latin"], display: "swap" });

export default function SorteoPage() {
  const abierto = sorteoAbierto();

  const incluye = [
    "Gratis y sin compra: solo inscribes tu patente.",
    `${SORTEO_GANADORES} ganadores, cada uno con 1 Lavado Full Túnel.`,
    `¿Primera vez en ZPlash? Te quedan al tiro ${fmtCLP(SORTEO_CUPON_VALOR)} de descuento para tu primer Lavado Full Túnel.`,
    "¿Ya eres cliente? Si tu ficha tiene nombre, correo y celular, ya estás participando sin hacer nada.",
  ];

  const preguntas = [
    {
      q: "¿Cómo participo?",
      a: [
        "Deja tu nombre, correo, celular y patente en el formulario de esta página.",
        "Listo: con eso ya estás participando y te llega tu número de participación al correo.",
        "Si ya eres cliente de ZPlash y tu ficha tiene nombre, correo y celular, ya estás participando automáticamente. Si te falta alguno, complétalo en Mi Cuenta y quedas participando.",
      ],
    },
    {
      q: "¿Cuándo es el sorteo?",
      a: [`El ${SORTEO_FECHA_TEXTO}. Puedes inscribirte hasta el ${SORTEO_CIERRE_TEXTO}.`],
    },
    {
      q: "¿Cuántas veces puedo participar?",
      a: ["Una participación por patente y una por correo. Si tienes dos autos, inscribe cada uno con un correo distinto."],
    },
    {
      q: "¿Cómo sé si gané?",
      a: ["Te avisamos por correo y por teléfono a los datos de tu inscripción. Tienes 7 días para responder."],
    },
    {
      q: "¿Cuándo uso el lavado que gané?",
      a: [
        `En el local, ${SORTEO_DIAS_CANJE_TEXTO}, hasta el ${SORTEO_PREMIO_VALIDO_HASTA_TEXTO} (incluido).`,
        "Queda cargado a tu patente: llegas y pasas, no tienes que mostrar nada.",
      ],
    },
    {
      q: `¿Cómo funcionan los ${fmtCLP(SORTEO_CUPON_VALOR)} de descuento?`,
      a: [
        "Son para las patentes que nunca han venido a ZPlash, y valen para el primer Lavado Full Túnel.",
        `Quedan guardados en tu patente por ${SORTEO_CUPON_DIAS} días: llegas y pasas, se aplican solos.`,
        "Son aparte del sorteo: los recibes aunque no ganes.",
      ],
    },
  ];

  return (
    <div id="app">
      <ClienteHeader titulo="Sorteo" volverHref="/" />

      <main className="relative w-full overflow-hidden">
        <FondoPlan />

        <div className="relative mx-auto flex max-w-md flex-col items-center px-4 pt-8 pb-10">
          <p className="m-0 text-xs font-semibold tracking-[0.18em] text-[#FFC72C] uppercase">Sorteo · {SORTEO_FECHA_TEXTO}</p>
          <h1 className="m-0 mt-2 text-center text-3xl font-extrabold tracking-tight text-white">Sorteamos {SORTEO_PREMIO} Full Túnel</h1>
          <p className="m-0 mt-3 mb-16 text-center text-[15px] text-neutral-200">
            Inscríbete gratis con tu patente.
          </p>

          <PricingCard.Card className="max-w-sm border-[#E5AE00] ring-2 ring-[#FFC72C]">
            <PricingCard.Header className="bg-[#FFF8E1]">
              <PricingCard.Plan className="mb-6 flex-col items-start justify-start gap-3">
                <span
                  className={cn(
                    russo.className,
                    "relative z-10 -mt-12 -ml-1 block -skew-x-12 text-[44px] leading-[0.95] text-neutral-950 select-none",
                  )}
                  style={{ textShadow: "-3px 2px 0 #FFC72C" }}
                >
                  ¡Sorteamos {SORTEO_PREMIO}!
                </span>
                <PricingCard.PlanName>
                  <Gift className="text-[#B58500]" aria-hidden="true" />
                  <h2 className="m-0 text-base font-semibold text-neutral-900">Sorteo</h2>
                </PricingCard.PlanName>
              </PricingCard.Plan>
              <PricingCard.Badge className="relative -mt-3 mb-4 inline-block max-w-full border-[#E5AE00] bg-[#FFC72C] font-semibold whitespace-nowrap text-neutral-900">
                GRATIS · SIN COMPRA
              </PricingCard.Badge>
              <PricingCard.Price className="mb-1">
                <PricingCard.MainPrice className="text-neutral-900">{fmtCLP(0)}</PricingCard.MainPrice>
                <PricingCard.Period>para participar</PricingCard.Period>
              </PricingCard.Price>
              <p className="m-0 text-[13px] font-semibold text-[#8A6500]">
                {SORTEO_GANADORES} ganadores · {SORTEO_FECHA_CORTA}
              </p>
            </PricingCard.Header>

            <PricingCard.Body className="space-y-4 pt-4">
              {abierto ? (
                <RegistroSorteo />
              ) : (
                <p className="m-0 text-sm text-neutral-600">Las inscripciones cerraron el {SORTEO_CIERRE_TEXTO}. ¡Gracias por participar!</p>
              )}
              <PricingCard.Separator>Incluye</PricingCard.Separator>
              <PricingCard.List className="m-0 list-none p-0">
                {incluye.map((x) => (
                  <PricingCard.ListItem key={x} className="text-neutral-600">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#B58500]" aria-hidden="true" />
                    <span>{x}</span>
                  </PricingCard.ListItem>
                ))}
              </PricingCard.List>
            </PricingCard.Body>
          </PricingCard.Card>

          <p className="m-0 mt-6 text-center text-sm text-neutral-200">
            Los lavados ganados se usan {SORTEO_DIAS_CANJE_TEXTO}.{" "}
            <Link href="/sorteo/bases" className="font-semibold text-[#FFC72C]">
              Ver bases del sorteo
            </Link>
          </p>
        </div>
      </main>

      <div className="content">
        <h3 style={{ margin: "22px 0 12px" }}>Preguntas frecuentes</h3>
        <FaqAccordion preguntas={preguntas} />
      </div>
    </div>
  );
}
