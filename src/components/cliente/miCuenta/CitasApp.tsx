"use client";

import { CalendarDays } from "lucide-react";
import Patente from "@/components/cliente/Patente";
import { citasPorVenir, diaYHoraDeCita } from "@/lib/agendaWeb";
import { Aparece } from "./PiezasApp";

interface Cita {
  id: string;
  patente: string;
  fechaHora: string;
  estado: string;
  servicios: string[];
}

/** Horas agendadas por venir, en Inicio de la app sobre los descuentos (pedido
 * del dueño, 20-dic-2026). Sin ninguna no ocupa espacio. */
export function CitasApp({ citas }: { citas: Cita[] }) {
  const porVenir = citasPorVenir(citas);
  if (!porVenir.length) return null;
  return (
    <Aparece>
      <section className="app-beneficios">
        <h3>{porVenir.length > 1 ? "Tus horas agendadas" : "Tu hora agendada"}</h3>
        <ul>
          {porVenir.map((c) => {
            const { dia, hora } = diaYHoraDeCita(c.fechaHora);
            return (
              <li key={c.id} className="app-beneficio app-cita">
                <CalendarDays size={26} aria-hidden />
                <span>
                  <b>
                    {dia}, {hora}
                  </b>
                  {c.servicios.length > 0 && <small>{c.servicios.join(" + ")}</small>}
                  <Patente patente={c.patente} />
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </Aparece>
  );
}
