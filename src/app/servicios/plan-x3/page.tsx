import type { Metadata } from "next";
import { PASES_INCLUIDOS_X3, PASES_INCLUIDOS_X5 } from "@/lib/helpers";
import { getPreciosPublicos } from "@/lib/preciosPublicos";
import PlanLanding from "@/components/cliente/PlanLanding";

export const metadata: Metadata = {
  title: "Plan X3 · 3 lavados de auto al mes en Temuco | ZPlash",
  description:
    "3 lavados por túnel al mes en Temuco con aspirado autoservicio sin límite de tiempo. Renovación automática con tarjeta, cancelas cuando quieras.",
  alternates: { canonical: "/servicios/plan-x3" },
};

// Ver nota en /cliente/page.tsx: precios siempre frescos desde la base.
export const dynamic = "force-dynamic";

export default async function PlanX3Page() {
  const precios = await getPreciosPublicos();

  return (
    <PlanLanding
      nombre="Plan X3"
      lavados={PASES_INCLUIDOS_X3}
      precio={precios.planX3Oneclick.precio}
      href="/servicios/plan-x3"
      descripcion="Ideal para quienes lavan el auto un par de veces al mes y quieren olvidarse de pagar cada vez."
      itemPagar="plan_x3"
      otroPlan={{
        nombre: "Plan X5",
        lavados: PASES_INCLUIDOS_X5,
        precio: precios.planOneclick.precio,
        href: "/servicios/plan-mensual",
        texto: "¿Lavas más seguido?",
      }}
    />
  );
}
