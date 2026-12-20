"use client";

import type { ReactNode } from "react";
import { fmtFecha } from "@/lib/helpers";
import type { PlanAMedias } from "@/lib/helpers/planAMedias";
import { QrPlanConTarjeta } from "./OperadorFoundOfertas";
import estilos from "./AvisoPlanAMedias.module.css";

// El cliente que quiso el plan y quedó a medio camino (19-dic-2026): se le
// avisa al operador antes que cualquier oferta, para cerrarlo con el auto ahí.
// El mesón no cobra planes, así que se cierra con el mismo QR de siempre.
function textos({ motivo, plan, fecha }: PlanAMedias): { titulo: string; detalle: string } {
  const dia = fmtFecha(fecha);
  if (motivo === "cobro_rechazado") {
    return {
      titulo: `No se pudo cobrar su ${plan}`,
      detalle: `El banco rechazó el cobro el ${dia} y por eso no tiene plan vigente. Que lo pague ahora con el QR; si su tarjeta no tenía cupo, puede usar otra.`,
    };
  }
  if (motivo === "no_resulto") {
    return {
      titulo: "Quiso poner su tarjeta en la web y no resultó",
      detalle: `Lo intentó el ${dia} y la tarjeta no quedó inscrita. Ofrécele contratar el ${plan} ahora, con la misma tarjeta o con otra.`,
    };
  }
  return {
    titulo: `Su ${plan} quedó a medio camino`,
    detalle: `El ${dia} empezó a contratarlo en la web y no terminó de poner su tarjeta. No se le cobró nada. Ayúdalo a terminar ahora con el QR.`,
  };
}

export default function AvisoPlanAMedias({
  aMedias,
  patente,
  precio,
  perfilId,
  aviso,
}: {
  aMedias: PlanAMedias;
  patente: string;
  precio: { primerCobro: number; mensual: number };
  perfilId?: string;
  aviso?: ReactNode;
}) {
  const { titulo, detalle } = textos(aMedias);
  return (
    <div className={`ofertas-operador ${estilos.bloque}`} role="status">
      <div className={estilos.franja}>
        <h4>{titulo}</h4>
        <p>{detalle}</p>
      </div>
      <QrPlanConTarjeta patente={patente} precio={precio} perfilId={perfilId} plan={aMedias.plan} aviso={aviso} />
    </div>
  );
}
