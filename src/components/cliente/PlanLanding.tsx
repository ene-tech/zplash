import Link from "next/link";
import { CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { fmtCLP } from "@/lib/helpers";
import * as PricingCard from "@/components/ui/pricing-card";
import FaqAccordion from "@/components/cliente/FaqAccordion";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import { BOTON_PLAN, incluyePlan } from "@/components/cliente/planEstilo";
import { FondoPlan, NumeroLavados } from "@/components/cliente/planVisual";

// Landing de un plan mensual (/servicios/plan-mensual = X5, /servicios/plan-x3):
// una sola tarjeta de ui/pricing-card centrada sobre grilla de puntos y foco
// de luz (demo de 21st.dev), en el dorado de la portada. Los dos planes son
// iguales salvo lavados y precio, así que comparten página.
interface PlanInfo {
  nombre: string; // "Plan X5"
  lavados: number;
  precio: number;
  href: string; // su landing
}

export interface PlanLandingProps extends PlanInfo {
  descripcion: string;
  itemPagar: string; // ?item= de /pagar
  etiqueta?: string;
  lavadoExtra?: boolean; // muestra el lavado extra a $3.990 (hoy solo el X5 lo anuncia)
  otroPlan?: PlanInfo & { texto: string };
}

export default function PlanLanding({ nombre, lavados, precio, descripcion, itemPagar, etiqueta, lavadoExtra, otroPlan }: PlanLandingProps) {
  const otro = otroPlan && otroPlan.precio > 0 ? otroPlan : undefined;
  // Si el otro plan trae más lavados, se muestra como "lo que no incluye" (con ✕), igual que el demo
  const otroEsMayor = !!otro && otro.lavados > lavados;

  const incluye = incluyePlan(lavados, lavadoExtra);

  const preguntas = [
    {
      q: `¿Qué incluye el ${nombre}?`,
      a: [
        `${lavados} lavados Full Túnel durante el mes que va desde la contratación.`,
        "Máximo 1 ingreso cada 24 horas.",
        `Aspirado autoservicio sin límite de tiempo, en cada uno de los ${lavados} lavados, después de pasar por el túnel.`,
        ...(lavadoExtra ? ["Si usas todos los lavados del plan, cada lavado extra en el mes te sale $3.990."] : []),
        "Válido para una patente; puede cambiarse al término del período.",
        "Para vehículos de uso particular o empresa; prohibido para transporte público, taxi, Uber o colectivos.",
      ],
    },
    {
      q: "¿Cómo contrato mi plan?",
      a: [
        "Desde la web, en la sección Pagar, ingresando tu patente e inscribiendo tu tarjeta de crédito.",
        "Si estás en el local, te mostramos un código QR para inscribirla desde tu celular.",
        "El plan se cobra siempre con renovación automática mensual: no hay que acordarse de pagarlo, y se cancela cuando quieras.",
      ],
    },
    {
      q: "¿Qué pasa si mi plan vence?",
      a: [
        "Puedes seguir viniendo y pagar un lavado único.",
        "Puedes volver a activar tu plan desde la web apenas quieras.",
        "Te avisamos cuando esté por vencer.",
      ],
    },
    ...(otroPlan
      ? [
          {
            q: `¿Puedo tener el ${nombre} y el ${otroPlan.nombre}?`,
            a: [`Cada patente tiene un solo plan a la vez: el ${nombre} o el ${otroPlan.nombre}.`],
          },
        ]
      : []),
    {
      q: "¿Qué medios de pago aceptan?",
      a: [
        "En el local: efectivo, tarjeta y transferencia bancaria.",
        "El plan, desde la web: tarjeta de crédito inscrita con Oneclick (renovación automática).",
        "Lavado único, zona de aspirado y Lavado de Chasis con Ducha Química, desde la web: tarjetas de crédito o débito a través de Webpay Plus.",
      ],
    },
  ];

  return (
    <div id="app">
      <ClienteHeader titulo={nombre} volverHref="/#lavados" />

      <main className="relative w-full overflow-hidden">
        <FondoPlan />

        <div className="relative mx-auto flex max-w-md flex-col items-center px-4 pt-8 pb-10">
          <p className="m-0 text-xs font-semibold tracking-[0.18em] text-[#FFC72C] uppercase">Plan mensual</p>
          <h1 className="m-0 mt-2 text-center text-3xl font-extrabold tracking-tight text-white">{nombre} Full Túnel</h1>
          <p className="m-0 mt-3 mb-16 text-center text-[15px] text-neutral-200">{descripcion}</p>

          <PricingCard.Card className="max-w-sm border-[#E5AE00] ring-2 ring-[#FFC72C]">
            <PricingCard.Header className="bg-[#FFF8E1]">
              <PricingCard.Plan className="mb-6 items-start justify-start gap-3">
                <NumeroLavados lavados={lavados} />
                <PricingCard.PlanName>
                  <RefreshCw className="text-[#B58500]" aria-hidden="true" />
                  <h2 className="m-0 text-base font-semibold text-neutral-900">{nombre}</h2>
                </PricingCard.PlanName>
              </PricingCard.Plan>
              {etiqueta && (
                <PricingCard.Badge className="relative -mt-3 mb-4 inline-block max-w-full border-[#E5AE00] bg-[#FFC72C] font-semibold whitespace-nowrap text-neutral-900">
                  {etiqueta}
                </PricingCard.Badge>
              )}
              <PricingCard.Price className="mb-1">
                <PricingCard.MainPrice className="text-neutral-900">{fmtCLP(precio)}</PricingCard.MainPrice>
                <PricingCard.Period>/ mes</PricingCard.Period>
              </PricingCard.Price>
              <p className="m-0 text-[13px] font-semibold text-[#8A6500]">
                {lavados} lavados al mes · {fmtCLP(Math.round(precio / lavados))} c/u
              </p>
              <Link
                href={`/pagar?item=${itemPagar}`}
                className={`${BOTON_PLAN} mt-4`}
              >
                Activar {nombre}
              </Link>
            </PricingCard.Header>

            <PricingCard.Body className="space-y-4 pt-0">
              <PricingCard.Description className="m-0 text-sm text-neutral-600">
                Inscribes tu tarjeta de crédito una vez y te cobramos automáticamente cada mes.
              </PricingCard.Description>
              <PricingCard.Separator>Incluye</PricingCard.Separator>
              <PricingCard.List className="m-0 list-none p-0">
                {incluye.map((x) => (
                  <PricingCard.ListItem key={x} className="text-neutral-600">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#B58500]" aria-hidden="true" />
                    <span>{x}</span>
                  </PricingCard.ListItem>
                ))}
              </PricingCard.List>

              {otro && otroEsMayor && (
                <>
                  <PricingCard.Separator>{`Solo en el ${otro.nombre}`}</PricingCard.Separator>
                  <PricingCard.List className="m-0 list-none p-0">
                    <PricingCard.ListItem className="text-neutral-600 opacity-75">
                      <XCircle className="mt-0.5 size-4 shrink-0 text-neutral-400" aria-hidden="true" />
                      <span>
                        {otro.lavados} lavados al mes por {fmtCLP(otro.precio)}
                      </span>
                    </PricingCard.ListItem>
                  </PricingCard.List>
                </>
              )}
            </PricingCard.Body>
          </PricingCard.Card>

          {otro && (
            <p className="m-0 mt-6 text-center text-sm text-neutral-200">
              {otro.texto}{" "}
              <Link href={otro.href} className="font-semibold text-[#FFC72C]">
                Ver {otro.nombre}: {otro.lavados} lavados por {fmtCLP(otro.precio)} / mes
              </Link>
            </p>
          )}
        </div>
      </main>

      <div className="content">
        <h3 style={{ margin: "22px 0 12px" }}>Preguntas frecuentes</h3>
        <FaqAccordion preguntas={preguntas} />
      </div>
    </div>
  );
}
