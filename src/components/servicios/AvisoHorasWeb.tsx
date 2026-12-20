"use client";

import { autoYTamanoDeNota, notasDeHoraPagada } from "@/lib/agenda";
import { diaYHoraDeCita } from "@/lib/agendaWeb";
import { TAMANO_LABEL, type Cita, type Servicio } from "@/types";
import type { HorasWeb } from "./useHorasWeb";

type Props = {
  horas: HorasWeb;
  error: boolean;
  servicios: Servicio[];
  /** La que se está cobrando con el formulario. */
  cobrandoId?: string;
  onCobrar: (cita: Cita) => void;
  onSoltar: () => void;
};

/** Horas que esta patente agendó en la web, en el formulario donde el mesón
 * cobra los servicios: las pagadas para que no las cobre de nuevo, y las que
 * faltan por cobrar para que no las agende otra vez. */
export default function AvisoHorasWeb({ horas, error, servicios, cobrandoId, onCobrar, onSoltar }: Props) {
  if (error) {
    return (
      <div className="err" role="alert">
        No se pudo revisar si esta patente agendó o ya pagó en la web. Vuelve a buscarla antes de cobrar.
      </div>
    );
  }
  const nombres = (c: Cita) => c.servicioIds.flatMap((id) => servicios.find((s) => s.id === id)?.nombre ?? []).join(" + ");
  return (
    <>
      {horas.pagadas.map(({ cita, texto, faltaSaldo }) => {
        const { dia, hora } = diaYHoraDeCita(cita.fechaHora);
        return (
          <div key={cita.id} className="offer-card" role="status">
            <strong>{texto}</strong>
            <p style={{ margin: "6px 0 0" }}>{nombres(cita)}</p>
            <p style={{ margin: "6px 0 0" }}>
              Hora del {dia} a las {hora}.{" "}
              {faltaSaldo ? "El saldo se cobra más abajo, en «Servicios registrados», al pasarla a Retirado." : "No se la cobres de nuevo."}
            </p>
            <p style={{ margin: "6px 0 0", color: "var(--gray)", fontSize: 13 }}>{notasDeHoraPagada(cita.notas)}</p>
          </div>
        );
      })}
      {horas.porCobrar.map((c) => {
        const { dia, hora } = diaYHoraDeCita(c.fechaHora);
        const { auto, tamano } = autoYTamanoDeNota(c.notas);
        return (
          <div key={c.id} className="offer-card" role="status">
            <strong>Agendó en la web y falta cobrarle</strong>
            <p style={{ margin: "6px 0 0" }}>{nombres(c)}</p>
            <p style={{ margin: "6px 0 0" }}>
              Hora del {dia} a las {hora}.
            </p>
            {tamano && (
              <p style={{ margin: "6px 0 0", color: "var(--gray)", fontSize: 13 }}>
                {[auto, `tamaño ${TAMANO_LABEL[tamano]}`].filter(Boolean).join(" · ")}
              </p>
            )}
            {c.id === cobrandoId ? (
              <>
                <p style={{ margin: "12px 0 0", color: "var(--gold)" }}>La estás cobrando con este formulario.</p>
                <button type="button" className="btn ghost" onClick={onSoltar}>
                  No cobrarla ahora
                </button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => onCobrar(c)}>
                Cobrar esta hora
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
