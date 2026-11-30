import type { Metadata } from "next";
import { PASES_INCLUIDOS_X3, PASES_INCLUIDOS_X5 } from "@/lib/helpers";
import { getPreciosPublicos } from "@/lib/preciosPublicos";
import PlanLanding from "@/components/cliente/PlanLanding";

export const metadata: Metadata = {
  title: "Plan mensual de lavado de autos en Temuco · Plan X5 | ZPlash",
  description:
    "5 lavados por túnel al mes en Temuco con aspirado autoservicio sin límite de tiempo. Renovación automática con tarjeta, cancelas cuando quieras.",
  alternates: { canonical: "/servicios/plan-mensual" },
};

// Ver nota en /cliente/page.tsx: precios siempre frescos desde la base.
export const dynamic = "force-dynamic";

export default async function PlanMensualPage() {
  const precios = await getPreciosPublicos();

  return (
    <PlanLanding
      nombre="Plan X5"
      lavados={PASES_INCLUIDOS_X5}
      precio={precios.planOneclick.precio}
      href="/servicios/plan-mensual"
      etiqueta="TOP#1 - IMPOSIBLE MÁS BARATO!"
      descripcion="Ideal para quienes usan el auto a diario y quieren mantenerlo siempre limpio sin pensar en pagar cada vez."
      itemPagar="plan"
      lavadoExtra
      otroPlan={{
        nombre: "Plan X3",
        lavados: PASES_INCLUIDOS_X3,
        precio: precios.planX3Oneclick.precio,
        href: "/servicios/plan-x3",
        texto: "¿Lavas menos seguido?",
      }}
    />
  );
}
