"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import Patente from "@/components/cliente/Patente";
import { ElegirDiaHora, fechaLarga } from "@/components/cliente/agendar/partes";
import { citasPorVenir, diaYHoraDeCita, enSantiago, type JornadaWeb } from "@/lib/agendaWeb";
import { Aparece } from "./PiezasApp";

interface Cita {
  id: string;
  patente: string;
  fechaHora: string;
  estado: string;
  servicios: string[];
}
type Agenda = { duracion: number; dias: { fecha: string; horas: string[]; jornada: JornadaWeb | null }[] };

const RUTA = "/api/cliente/mi-cuenta/cita";

/** Horas agendadas por venir, en Inicio de la app sobre los descuentos (pedido
 * del dueño, 20-dic-2026). Sin ninguna no ocupa espacio. */
export function CitasApp({ citas, onCambio }: { citas: Cita[]; onCambio: () => void }) {
  const porVenir = citasPorVenir(citas);
  const [aviso, setAviso] = useState("");
  if (!porVenir.length && !aviso) return null;
  return (
    <Aparece>
      <section className="app-beneficios">
        {porVenir.length > 0 && <h3>{porVenir.length > 1 ? "Tus horas agendadas" : "Tu hora agendada"}</h3>}
        {aviso && (
          <p role="status" className="app-cita-aviso">
            {aviso}
          </p>
        )}
        <ul>
          {porVenir.map((c) => (
            <CitaApp
              key={c.id}
              cita={c}
              onAbrir={() => setAviso("")}
              onHecho={(texto) => {
                setAviso(texto);
                onCambio();
              }}
            />
          ))}
        </ul>
      </section>
    </Aparece>
  );
}

/** Una hora, con cambiarla o cancelarla (pedido del dueño, 20-dic-2026). */
function CitaApp({ cita, onAbrir, onHecho }: { cita: Cita; onAbrir: () => void; onHecho: (texto: string) => void }) {
  const { dia, hora } = diaYHoraDeCita(cita.fechaHora);
  const [modo, setModo] = useState<"cambiar" | "cancelar" | null>(null);
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [fecha, setFecha] = useState<string | null>(null);
  const [elegida, setElegida] = useState<{ fecha: string; hora: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  // La de hoy que ya empezó se sigue viendo, pero la maneja el mesón.
  const [abierta] = useState(() => Date.now());
  const seMueve = new Date(cita.fechaHora).getTime() > abierta;

  const diaElegido = agenda?.dias.find((d) => d.fecha === fecha);
  const horaValida = elegida && elegida.fecha === fecha && diaElegido?.horas.includes(elegida.hora) ? elegida.hora : null;

  async function cargar() {
    setOcupado(true);
    try {
      const res = await fetch(`${RUTA}?id=${encodeURIComponent(cita.id)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) return setError(data.error || "No pudimos cargar la agenda.");
      setAgenda(data);
      // Parte en el día que ya tenía, si le quedan horas.
      const partida = fecha ?? enSantiago(cita.fechaHora).fecha;
      setFecha(data.dias.some((d: { fecha: string }) => d.fecha === partida) ? partida : (data.dias[0]?.fecha ?? null));
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setOcupado(false);
    }
  }

  function abrir(m: "cambiar" | "cancelar" | null) {
    if (m) onAbrir();
    setModo(m);
    setError("");
    setAgenda(null);
    setElegida(null);
    if (m === "cambiar") cargar();
  }

  async function enviar(cambio: { accion: "cancelar" } | { accion: "cambiar"; fecha: string; hora: string }) {
    setOcupado(true);
    setError("");
    try {
      const res = await fetch(RUTA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cita.id, ...cambio }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No pudimos guardar el cambio.");
        setOcupado(false);
        // Alguien la tomó recién: que la lista no la siga ofreciendo.
        if (data.motivo === "ocupada") cargar();
        return;
      }
      setOcupado(false);
      setModo(null);
      onHecho(
        cambio.accion === "cancelar"
          ? `Cancelaste tu hora del ${dia} a las ${hora}.`
          : `Listo, te esperamos el ${fechaLarga(cambio.fecha).toLowerCase()} a las ${cambio.hora}.`
      );
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
      setOcupado(false);
    }
  }

  return (
    <li className="app-beneficio app-cita">
      <CalendarDays size={26} aria-hidden />
      <span>
        <b>
          {dia}, {hora}
        </b>
        {cita.servicios.length > 0 && <small>{cita.servicios.join(" + ")}</small>}
        <Patente patente={cita.patente} />
      </span>
      {seMueve && !modo && (
        <div className="app-cita-acciones">
          <button type="button" className="btn ghost" onClick={() => abrir("cambiar")}>
            Cambiar hora
          </button>
          <button type="button" className="btn ghost" onClick={() => abrir("cancelar")}>
            Cancelar
          </button>
        </div>
      )}
      {modo && (
        <div className="app-cita-panel">
          {modo === "cambiar" && (
            <ElegirDiaHora
              a={{
                agenda,
                cargando: ocupado,
                dia: diaElegido,
                fecha,
                elegida,
                horaValida,
                elegirDia: (f) => {
                  setFecha(f);
                  setElegida(null);
                },
                setElegida,
              }}
              servicio={cita.servicios.join(" + ") || "mi hora agendada"}
            />
          )}
          {modo === "cancelar" && <p>¿Cancelas tu hora del {dia} a las {hora}? Quedará libre para otra persona.</p>}
          {error && (
            <p role="alert" className="app-cita-error">
              {error}{" "}
              {/WhatsApp/.test(error) && (
                <a
                  href={"https://wa.me/56957969446?text=" + encodeURIComponent(`Hola, quiero cambiar o cancelar mi hora del ${dia} a las ${hora}, patente ${cita.patente}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Abrir WhatsApp
                </a>
              )}
            </p>
          )}
          <div className="app-cita-acciones">
            {modo === "cambiar" ? (
              <button
                type="button"
                className="btn"
                disabled={ocupado || !fecha || !horaValida}
                onClick={() => fecha && horaValida && enviar({ accion: "cambiar", fecha, hora: horaValida })}
              >
                {ocupado && agenda ? "Guardando..." : "Confirmar cambio"}
              </button>
            ) : (
              <button type="button" className="btn danger" disabled={ocupado} onClick={() => enviar({ accion: "cancelar" })}>
                {ocupado ? "Cancelando..." : "Sí, cancelar"}
              </button>
            )}
            <button type="button" className="btn ghost" disabled={ocupado && !!agenda} onClick={() => abrir(null)}>
              Volver
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
