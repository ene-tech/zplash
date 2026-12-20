"use client";

import { useEffect, useState } from "react";
import { horasPagadasEnWeb } from "@/lib/serverActions";

type Horas = Awaited<ReturnType<typeof horasPagadasEnWeb>>;

/** Horas que esta patente ya pagó en la web, en el formulario donde el mesón
 * cobra los servicios: sin este aviso se las podrían cobrar de nuevo. */
export default function AvisoHoraPagada({ patente }: { patente: string }) {
  const [horas, setHoras] = useState<Horas | "error">([]);

  useEffect(() => {
    let vigente = true;
    horasPagadasEnWeb(patente).then(
      (h) => vigente && setHoras(h),
      () => vigente && setHoras("error")
    );
    return () => {
      vigente = false;
    };
  }, [patente]);

  if (horas === "error") {
    return (
      <div className="err" role="alert">
        No se pudo revisar si esta patente ya pagó en la web. Pregúntale antes de cobrar.
      </div>
    );
  }
  return horas.map((h) => (
    <div key={h.id} className="offer-card" role="status">
      <strong>{h.texto}</strong>
      <p style={{ margin: "6px 0 0" }}>{h.servicio}</p>
      <p style={{ margin: "6px 0 0" }}>
        Hora del {h.dia} a las {h.hora}. No se la cobres de nuevo.
      </p>
      {h.notas && <p style={{ margin: "6px 0 0", color: "var(--gray)", fontSize: 13 }}>{h.notas}</p>}
    </div>
  ));
}
