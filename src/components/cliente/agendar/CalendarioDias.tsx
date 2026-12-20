"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { sumarDiasYMD } from "@/lib/agendaWeb";
import css from "./CalendarioDias.module.css";

const SEMANA = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"];

const mesDe = (fecha: string) => fecha.slice(0, 7);
const enUtc = (fecha: string) => new Date(`${fecha}T12:00:00Z`);
const texto = (fecha: string, opciones: Intl.DateTimeFormatOptions) =>
  enUtc(fecha).toLocaleDateString("es-CL", { ...opciones, timeZone: "UTC" });

/** Mes completo para elegir el día (diseño pedido por el dueño, 19-dic-2026):
 * los días con horas libres van en blanco y el resto apagado. */
export default function CalendarioDias({
  disponibles,
  elegido,
  onElegir,
}: {
  /** Fechas AAAA-MM-DD con horas libres, en orden. */
  disponibles: string[];
  elegido: string | null;
  onElegir: (fecha: string) => void;
}) {
  // null = sigue al día elegido; con las flechas queda fijo en el mes que se mira.
  const [mesMirado, setMesMirado] = useState<string | null>(null);
  const mes = mesMirado ?? mesDe(elegido ?? disponibles[0]);
  const primero = `${mes}-01`;
  const inicio = sumarDiasYMD(primero, -enUtc(primero).getUTCDay());
  const dias = Array.from({ length: 42 }, (_, i) => sumarDiasYMD(inicio, i));
  const libres = new Set(disponibles);

  return (
    <div className={css.calendario} role="group" aria-label="Elige el día">
      <div className={css.cabecera}>
        <button
          type="button"
          aria-label="Mes anterior"
          disabled={mes <= mesDe(disponibles[0])}
          onClick={() => setMesMirado(mesDe(sumarDiasYMD(primero, -1)))}
        >
          <ChevronLeft aria-hidden />
        </button>
        <p aria-live="polite">
          <span className={css.mes}>{texto(primero, { month: "long" })}</span>
          <span className={css.raya} aria-hidden />
          {mes.slice(0, 4)}
        </p>
        <button
          type="button"
          aria-label="Mes siguiente"
          disabled={mes >= mesDe(disponibles[disponibles.length - 1])}
          onClick={() => setMesMirado(mesDe(sumarDiasYMD(primero, 31)))}
        >
          <ChevronRight aria-hidden />
        </button>
      </div>
      <div className={css.grilla}>
        {SEMANA.map((d) => (
          <span key={d} className={css.semana} aria-hidden>
            {d}
          </span>
        ))}
        {dias.map((f) => {
          const numero = Number(f.slice(8));
          if (mesDe(f) !== mes) {
            return (
              <span key={f} className={css.otroMes} aria-hidden>
                {numero}
              </span>
            );
          }
          return (
            <button
              key={f}
              type="button"
              className={css.dia}
              disabled={!libres.has(f)}
              aria-pressed={f === elegido}
              aria-label={texto(f, { weekday: "long", day: "numeric", month: "long" })}
              onClick={() => {
                setMesMirado(null);
                onElegir(f);
              }}
            >
              <span>{numero}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
