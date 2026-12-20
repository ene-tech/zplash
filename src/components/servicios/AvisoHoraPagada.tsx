"use client";

import { useMemo } from "react";
import { useAppData } from "@/context/AppContext";
import { avisoPagoWeb, esEstadoFinal, pagosWebPorCita } from "@/lib/agenda";
import { diaYHoraDeCita } from "@/lib/agendaWeb";

/** Horas que esta patente ya pagó en la web, en el formulario donde el mesón
 * cobra los servicios: sin este aviso se las podrían cobrar de nuevo. */
export default function AvisoHoraPagada({ patente }: { patente: string }) {
  const { data } = useAppData();
  const pagosWeb = useMemo(() => pagosWebPorCita(data.ventas), [data.ventas]);
  return data.citas
    .filter((c) => c.patente === patente && !esEstadoFinal(c.estado) && pagosWeb.has(c.id))
    .map((c) => {
      const { dia, hora } = diaYHoraDeCita(c.fechaHora);
      return (
        <div key={c.id} className="offer-card" role="status">
          <strong>{avisoPagoWeb(c.estado, pagosWeb.get(c.id))?.texto}</strong>
          <p style={{ margin: "6px 0 0" }}>
            Es su hora del {dia} a las {hora}. No se la cobres de nuevo.
          </p>
          {c.notas && <p style={{ margin: "6px 0 0", color: "var(--gray)", fontSize: 13 }}>{c.notas}</p>}
        </div>
      );
    });
}
