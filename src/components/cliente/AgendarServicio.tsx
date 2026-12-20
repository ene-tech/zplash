"use client";

import { useAgendarServicio } from "./agendar/useAgendarServicio";
import { DatosReserva, DetalleReservada, ElegirDiaHora, ErrorAgenda } from "./agendar/partes";

/** Agenda de un servicio de precio único (/servicios/[id]): día → hora → datos
 * → reservada. Los que cobran según el auto usan AgendarPorPantallas. */
export default function AgendarServicio({ servicioId, nombreServicio }: { servicioId: string; nombreServicio: string }) {
  // Sin precio por tamaño el servidor igual pide uno: se manda "m".
  const a = useAgendarServicio({ servicioId, nombreServicio, tamano: "m" });

  if (a.reservada) {
    return (
      <div className="card" style={{ marginTop: 20 }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>¡Tu hora quedó agendada!</h3>
        <DetalleReservada reservada={a.reservada} />
      </div>
    );
  }

  return (
    <div style={{ marginTop: 20 }}>
      <h3 style={{ margin: "18px 0 10px", fontSize: 15 }}>Elige día y hora</h3>
      <ElegirDiaHora a={a} servicio={nombreServicio} />
      {a.horaValida && (
        <div className="card" style={{ marginTop: 18 }}>
          <DatosReserva a={a} servicio={nombreServicio} />
        </div>
      )}
      <ErrorAgenda a={a} />
    </div>
  );
}
