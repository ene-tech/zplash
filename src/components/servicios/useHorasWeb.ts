"use client";

import { useRef, useState } from "react";
import { horasWebDePatente } from "@/lib/serverActions";
import type { Cita } from "@/types";

export type HorasWeb = Awaited<ReturnType<typeof horasWebDePatente>>;

// Horas que la patente buscada agendó en la web y cuál eligió cobrar el
// operador. Se consultan al buscar, no salen de los datos del panel: ver
// horasWebDePatente en @/lib/pagos/pagoCitaAgendada.
export function useHorasWeb() {
  const [horas, setHoras] = useState<HorasWeb | "error" | null>(null);
  const [elegida, setElegida] = useState<Cita | null>(null);
  // Descarta la respuesta de una patente que ya no está en pantalla.
  const consulta = useRef(0);

  const limpiar = () => {
    consulta.current++;
    setHoras(null);
    setElegida(null);
  };

  const consultar = (patente: string) => {
    const esta = ++consulta.current;
    horasWebDePatente(patente).then(
      (h) => esta === consulta.current && setHoras(h),
      () => esta === consulta.current && setHoras("error")
    );
  };

  return { horas, elegida, setElegida, limpiar, consultar };
}
