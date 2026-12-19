"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronDown, Send, Settings2 } from "lucide-react";
import { fmtCaducidad } from "@/lib/helpers";
import type { VehiculoSesion } from "@/lib/sesionCliente";
import type { PreciosPublicos } from "@/components/cliente/types";
import TicketsCard from "@/components/cliente/tiposLavado/TicketsCard";
import { EditorRegla, agruparLotes, reglaDelLote, textoRegla } from "./PacksTicketsGestion";
import { TicketsYCuponesSection, linkCompartir, type CuponCuenta } from "./TicketsYCuponesSection";

// Pestaña "Tickets y Descuentos" de la app: los packs de la cuenta, con enviar un ticket por
// WhatsApp y configurar qué patentes pueden usarlo. Mismos datos y misma regla
// (/regla-patentes) que PacksTicketsGestion en la web.

// Códigos que ya se abrieron en WhatsApp desde este teléfono, para no mandar el
// mismo ticket a dos personas. Es solo un recordatorio local: no cambia el
// ticket, que sigue disponible hasta que alguien lo use.
const CLAVE_ENVIADOS = "zplash:tickets-enviados";
function leerEnviados(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CLAVE_ENVIADOS) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function Pack({
  loteId,
  tickets,
  vehiculos,
  enviados,
  onEnviado,
  onCambio,
}: {
  loteId: string;
  tickets: CuponCuenta[];
  vehiculos: VehiculoSesion[];
  enviados: string[];
  onEnviado: (codigo: string) => void;
  onCambio: () => void;
}) {
  // "lote" = regla del pack entero; un código = la de ese ticket.
  const [editando, setEditando] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  const disponibles = tickets.filter((t) => t.estado === "Disponible");
  const otros = tickets.filter((t) => t.estado !== "Disponible");
  const usados = tickets.filter((t) => t.estado === "Usado").length;
  const regla = reglaDelLote(tickets);
  // La más próxima entre los que quedan: un ticket sin usar puede tener
  // prórroga y uno ya usado conserva la fecha antigua.
  const vence = (disponibles.length ? disponibles : tickets).map((t) => t.fechaCaducidad).sort()[0];
  const listo = (guardado: boolean) => {
    setEditando(null);
    if (guardado) onCambio();
  };

  return (
    <section className="card app-pack">
      <header>
        <h4>{tickets[0].nombreLote}</h4>
        <p className="app-pack-cifra">
          <strong>{disponibles.length}</strong>
          <span>
            {disponibles.length === 1 ? "ticket disponible" : "tickets disponibles"}
            <small>
              de {tickets.length} · {usados} {usados === 1 ? "usado" : "usados"}
            </small>
          </span>
        </p>
        <div className="app-lavados-barra" aria-hidden>
          <span style={{ flexGrow: disponibles.length }} className={disponibles.length ? "on" : undefined} />
          {otros.length > 0 && <span style={{ flexGrow: otros.length }} />}
        </div>
        <p className="app-pack-pie">Válidos hasta el {fmtCaducidad(vence)} (incluido)</p>
      </header>

      {disponibles.length > 0 && (
        <div className="app-pack-regla">
          <div>
            <small>Los puede usar</small>
            <strong>{regla === "Distinta según el ticket" ? "Varía según el ticket" : regla}</strong>
          </div>
          <button type="button" className="btn ghost" onClick={() => setEditando(editando === "lote" ? null : "lote")}>
            <Settings2 size={16} aria-hidden /> Configurar
          </button>
        </div>
      )}
      {editando === "lote" && disponibles.length > 0 && (
        <EditorRegla
          titulo={`Quién puede usar los ${disponibles.length} tickets disponibles`}
          inicial={regla !== "Distinta según el ticket" ? disponibles[0].patentesAutorizadas : []}
          objetivo={{ loteId }}
          vehiculos={vehiculos}
          onListo={listo}
        />
      )}

      <ul>
        {(verTodos ? [...disponibles, ...otros] : disponibles.slice(0, 5)).map((t) => {
          const disponible = t.estado === "Disponible";
          return (
            <li key={t.codigo} className={disponible ? undefined : "apagado"}>
              <div className="app-pack-ticket">
                <div>
                  <strong>{t.codigo}</strong>
                  <small>
                    {disponible
                      ? textoRegla(t.patentesAutorizadas)
                      : t.estado === "Usado"
                        ? `Usado${t.patente ? ` por ${t.patente}` : ""}${t.fechaUso ? ` el ${new Date(t.fechaUso).toLocaleDateString("es-CL")}` : ""}`
                        : t.estado}
                  </small>
                  {disponible && enviados.includes(t.codigo) && <small className="enviado">Ya lo compartiste desde este teléfono</small>}
                </div>
                {disponible && (
                  <span>
                    <button
                      type="button"
                      className="btn ghost"
                      aria-label={`Configurar el ticket ${t.codigo}`}
                      onClick={() => setEditando(editando === t.codigo ? null : t.codigo)}
                    >
                      <Settings2 size={16} aria-hidden />
                    </button>
                    <a
                      className="btn"
                      href={linkCompartir(t)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Enviar el ticket ${t.codigo} por WhatsApp`}
                      onClick={() => onEnviado(t.codigo)}
                    >
                      <Send size={15} aria-hidden /> Enviar
                    </a>
                  </span>
                )}
              </div>
              {editando === t.codigo && (
                <EditorRegla
                  titulo={`Quién puede usar el ticket ${t.codigo}`}
                  inicial={t.patentesAutorizadas}
                  objetivo={{ codigo: t.codigo }}
                  vehiculos={vehiculos}
                  onListo={listo}
                />
              )}
            </li>
          );
        })}
      </ul>
      {(disponibles.length > 5 || otros.length > 0) && (
        <button type="button" className="app-pack-mas" aria-expanded={verTodos} onClick={() => setVerTodos(!verTodos)}>
          {verTodos ? "Ver menos" : `Ver los ${tickets.length} tickets`}
          <ChevronDown size={16} aria-hidden style={{ transform: verTodos ? "rotate(180deg)" : undefined }} />
        </button>
      )}
    </section>
  );
}

// Compra del pack dentro de la pestaña. No se manda a /pack-tickets: es una
// página de la web, sin la barra de la app ni cómo volver.
function ComprarPack({ onVolver }: { onVolver: () => void }) {
  const [precios, setPrecios] = useState<PreciosPublicos | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/pagos/precios")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setPrecios)
      .catch(() => setError(true));
  }, []);

  return (
    <>
      <button type="button" className="btn ghost app-volver" onClick={onVolver}>
        <ArrowLeft size={18} aria-hidden /> Volver a mis tickets
      </button>
      {error ? (
        <p className="card">No pudimos cargar los precios. Vuelve atrás e intenta de nuevo.</p>
      ) : (
        <TicketsCard precios={precios} linkLanding={false} />
      )}
    </>
  );
}

export function GestionTicketsApp({
  cupones,
  vehiculos,
  onCambio,
}: {
  cupones: CuponCuenta[];
  vehiculos: VehiculoSesion[];
  onCambio: () => void;
}) {
  // Se monta recién al tocar la pestaña, nunca en el servidor.
  const [enviados, setEnviados] = useState(leerEnviados);
  const lotes = agruparLotes(cupones);
  const [comprando, setComprando] = useState(false);

  // Abrir la compra deja una entrada en el historial, así el botón "atrás" del
  // teléfono vuelve a los tickets en vez de salir de la app.
  useEffect(() => {
    if (!comprando) return;
    const cerrar = () => setComprando(false);
    window.addEventListener("popstate", cerrar);
    return () => {
      window.removeEventListener("popstate", cerrar);
      // Se cerró con "Volver" o cambiando de pestaña: se saca la entrada, o el
      // siguiente "atrás" no haría nada.
      if (window.history.state?.compraPack) window.history.back();
    };
  }, [comprando]);
  const abrirCompra = () => {
    window.history.pushState({ compraPack: true }, "", window.location.href);
    setComprando(true);
    window.scrollTo({ top: 0 });
  };

  const marcarEnviado = (codigo: string) => {
    const nuevos = [...new Set([...enviados, codigo])];
    setEnviados(nuevos);
    try {
      localStorage.setItem(CLAVE_ENVIADOS, JSON.stringify(nuevos.slice(-500)));
    } catch {
      // Sin almacenamiento solo se pierde el recordatorio.
    }
  };

  if (comprando) return <ComprarPack onVolver={() => setComprando(false)} />;

  return (
    <>
      <header className="app-saludo">
        <h1>Tickets y Descuentos</h1>
        <p>Envía tickets por WhatsApp y decide qué patentes pueden usarlos.</p>
      </header>
      {lotes.length > 0 ? (
        lotes.map(([loteId, tickets]) => (
          <Pack
            key={loteId}
            loteId={loteId}
            tickets={tickets}
            vehiculos={vehiculos}
            enviados={enviados}
            onEnviado={marcarEnviado}
            onCambio={onCambio}
          />
        ))
      ) : (
        <section className="card app-pack-vacio">
          <h4>Aún no tienes packs para repartir</h4>
          <p>Con un Pack de Tickets puedes enviar lavados a tu familia o a tu equipo y elegir qué patentes los usan.</p>
          <button type="button" className="btn" onClick={abrirCompra}>
            Ver packs de tickets
          </button>
        </section>
      )}
      <TicketsYCuponesSection cupones={cupones} vehiculos={vehiculos} onAgregado={onCambio} enTarjetas />
    </>
  );
}
