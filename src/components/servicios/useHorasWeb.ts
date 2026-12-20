"use client";

import { useRef, useState } from "react";
import { horasWebDePatente } from "@/lib/serverActions";

export type HorasWeb = Awaited<ReturnType<typeof horasWebDePatente>>;

const NINGUNA: HorasWeb = { pagadas: [], porCobrar: [] };

// Horas que la patente buscada agendó en la web y cuál eligió cobrar el
// operador. Se consultan aparte, no salen de los datos del panel: ver
// horasWebDePatente en @/lib/pagos/pagoCitaAgendada.
export function useHorasWeb() {
  const [respuesta, setRespuesta] = useState<HorasWeb | "error" | null>(null);
  const [elegidaId, setElegidaId] = useState<string | null>(null);
  const consulta = useRef(0);

  const horas = !respuesta || respuesta === "error" ? NINGUNA : respuesta;

  const limpiar = () => {
    consulta.current++;
    setRespuesta(null);
    setElegidaId(null);
  };

  /** Lo que la patente tiene agendado ahora, o null si ya no es la que está en
   * pantalla. */
  const consultar = async (patente: string): Promise<HorasWeb | "error" | null> => {
    const esta = ++consulta.current;
    const r = await horasWebDePatente(patente).catch(() => "error" as const);
    if (esta !== consulta.current) return null;
    setRespuesta(r);
    return r;
  };

  return {
    horas,
    error: respuesta === "error",
    elegida: horas.porCobrar.find((c) => c.id === elegidaId),
    setElegidaId,
    limpiar,
    consultar,
  };
}
