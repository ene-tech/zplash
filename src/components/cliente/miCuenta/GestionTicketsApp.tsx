"use client";

import { useState } from "react";
import { ChevronDown, Gift, Settings2 } from "lucide-react";
import { fmtCaducidad } from "@/lib/helpers";
import type { VehiculoSesion } from "@/lib/sesionCliente";
import { ComprarAbierto } from "./ComprarAbierto";
import { EditorRegla, agruparLotes, reglaDelLote, textoRegla } from "./PacksTicketsGestion";
import { TicketsYCuponesSection, type CuponCuenta } from "./TicketsYCuponesSection";

// Pestaña "Tickets y Descuentos" de la app: los packs de la cuenta, con
// regalar o asignar tickets a otra persona (le llega correo y SMS con el link
// para registrar su patente, ver /api/cliente/mi-cuenta/enviar-tickets) y
// configurar qué patentes pueden usarlos. Misma regla (/regla-patentes) que
// PacksTicketsGestion en la web. Sin WhatsApp: cuesta más que SMS y correo.

/** Un envío hecho con "Regalar / asignar" (ver enviosDeLaCuenta). */
export interface EnvioCuenta {
  id: string;
  destinatarioNombre: string;
  destinatarioEmail: string;
  regalo: boolean;
  cantidad: number;
  usados: number;
  estado: "pendiente" | "registrado" | "anulado";
  patente: string | null;
  creadoEn: string;
}

/** Sin patentes = abierto: solo esos se pueden mandar. Uno configurado para
 * los autos de la cuenta se deja abierto antes en "Configurar". */
const esLibre = (t: CuponCuenta) => t.estado === "Disponible" && !t.patentesAutorizadas.length;

function FormularioEnvio({ loteId, maximo, onListo }: { loteId: string; maximo: number; onListo: (enviado: boolean) => void }) {
  const [cantidad, setCantidad] = useState(1);
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("+569");
  const [regalo, setRegalo] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");

  async function enviar() {
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/cliente/mi-cuenta/enviar-tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loteId, cantidad, nombre, email, telefono, regalo }),
      });
      const data: { ok: boolean; error?: string } = await res.json();
      if (data.ok) {
        onListo(true);
        return;
      }
      setErr(data.error || "No se pudo enviar, intenta de nuevo");
    } catch {
      setErr("Sin conexión. Revisa tu internet e intenta de nuevo.");
    }
    setEnviando(false);
  }

  return (
    <div className="card app-envio" style={{ margin: "10px 0" }}>
      <strong>¿A quién se los mandas?</strong>
      <small>Le llega un correo y un SMS con un link para registrar su patente. Hasta que lo haga, puedes anularlo.</small>
      {maximo > 1 && (
        <div className="field">
          <label htmlFor={`envio-cantidad-${loteId}`}>Cantidad de tickets</label>
          <div className="app-envio-cantidad">
            <button type="button" className="btn ghost" aria-label="Uno menos" disabled={cantidad <= 1 || enviando} onClick={() => setCantidad(cantidad - 1)}>
              −
            </button>
            <input
              id={`envio-cantidad-${loteId}`}
              value={cantidad}
              inputMode="numeric"
              onChange={(e) => setCantidad(Math.min(maximo, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)))}
              disabled={enviando}
            />
            <button type="button" className="btn ghost" aria-label="Uno más" disabled={cantidad >= maximo || enviando} onClick={() => setCantidad(cantidad + 1)}>
              +
            </button>
          </div>
        </div>
      )}
      <div className="field">
        <label htmlFor={`envio-nombre-${loteId}`}>Nombre</label>
        <input id={`envio-nombre-${loteId}`} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" disabled={enviando} />
      </div>
      <div className="field">
        <label htmlFor={`envio-email-${loteId}`}>Correo</label>
        <input id={`envio-email-${loteId}`} value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" autoComplete="off" disabled={enviando} />
      </div>
      <div className="field">
        <label htmlFor={`envio-telefono-${loteId}`}>Celular</label>
        <input id={`envio-telefono-${loteId}`} value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" autoComplete="off" disabled={enviando} />
      </div>
      <label className="app-envio-regalo">
        <input type="checkbox" checked={regalo} onChange={(e) => setRegalo(e.target.checked)} disabled={enviando} />
        <span>
          Enviar como regalo
          <small>{regalo ? "Le llega con diseño de regalo, de tu parte." : "Le llega como una asignación, por ejemplo para alguien de tu equipo."}</small>
        </span>
      </label>
      <div className="app-envio-botones">
        <button type="button" className="btn ghost" onClick={() => onListo(false)} disabled={enviando}>
          Cancelar
        </button>
        <button type="button" className="btn" onClick={enviar} disabled={enviando || !nombre.trim() || !email.trim()}>
          {enviando ? "Enviando..." : regalo ? "Regalar" : "Asignar"}
        </button>
      </div>
      <div className="err" role="alert">
        {err}
      </div>
    </div>
  );
}

function Pack({
  loteId,
  tickets,
  vehiculos,
  onCambio,
}: {
  loteId: string;
  tickets: CuponCuenta[];
  vehiculos: VehiculoSesion[];
  onCambio: () => void;
}) {
  // "lote" = regla del pack entero; un código = la de ese ticket; "envio" = regalar / asignar.
  const [editando, setEditando] = useState<string | null>(null);
  const [verTodos, setVerTodos] = useState(false);
  const disponibles = tickets.filter((t) => t.estado === "Disponible");
  const otros = tickets.filter((t) => t.estado !== "Disponible");
  const usados = tickets.filter((t) => t.estado === "Usado").length;
  const libres = tickets.filter(esLibre).length;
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
        <>
          <div className="app-pack-regla">
            <div>
              <small>Los puede usar</small>
              <strong>{regla === "Distinta según el ticket" ? "Varía según el ticket" : regla}</strong>
            </div>
            <button type="button" className="btn ghost" onClick={() => setEditando(editando === "lote" ? null : "lote")}>
              <Settings2 size={16} aria-hidden /> Configurar
            </button>
          </div>
          <div className="app-pack-regla">
            <div>
              <small>Regalar o asignar a otra persona</small>
              <strong>{libres ? (libres === 1 ? "1 ticket abierto para enviar" : `${libres} tickets abiertos para enviar`) : "Déjalos abiertos en Configurar"}</strong>
            </div>
            <button type="button" className="btn" disabled={!libres} onClick={() => setEditando(editando === "envio" ? null : "envio")}>
              <Gift size={16} aria-hidden /> Regalar / asignar
            </button>
          </div>
        </>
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
      {editando === "envio" && libres > 0 && <FormularioEnvio loteId={loteId} maximo={libres} onListo={listo} />}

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

function textoEstado(e: EnvioCuenta): string {
  if (e.estado === "anulado") return "Anulado: los tickets sin usar volvieron a tu cuenta";
  if (e.estado === "pendiente") return "Aún no registra su patente";
  const usados = e.usados ? ` · ${e.usados} de ${e.cantidad} usados` : "";
  return `Registrado para ${e.patente}${usados}`;
}

function Enviados({ envios, onCambio }: { envios: EnvioCuenta[]; onCambio: () => void }) {
  const [anulando, setAnulando] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function anular(e: EnvioCuenta) {
    if (!window.confirm(`¿Anular el envío a ${e.destinatarioNombre}? Los tickets sin usar vuelven a tu cuenta y su link deja de servir.`)) return;
    setErr("");
    setAnulando(e.id);
    try {
      const res = await fetch("/api/cliente/mi-cuenta/anular-envio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: e.id }),
      });
      const data: { ok: boolean; error?: string } = await res.json();
      if (data.ok) onCambio();
      else setErr(data.error || "No se pudo anular");
    } catch {
      setErr("Sin conexión. Revisa tu internet e intenta de nuevo.");
    }
    setAnulando(null);
  }

  return (
    <section className="card app-pack">
      <h4>Enviados</h4>
      <ul>
        {envios.map((e) => (
          <li key={e.id} className={e.estado === "anulado" ? "apagado" : undefined}>
            <div className="app-pack-ticket">
              <div>
                <strong>
                  {e.destinatarioNombre} · {e.cantidad === 1 ? "1 ticket" : `${e.cantidad} tickets`}
                </strong>
                <small>
                  {e.regalo ? "Regalo" : "Asignación"} del {new Date(e.creadoEn).toLocaleDateString("es-CL")} · {e.destinatarioEmail}
                </small>
                <small>{textoEstado(e)}</small>
              </div>
              {e.estado === "pendiente" && (
                <span>
                  <button type="button" className="btn ghost" disabled={anulando !== null} onClick={() => anular(e)}>
                    {anulando === e.id ? "Anulando..." : "Anular"}
                  </button>
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="err" role="alert">
        {err}
      </div>
    </section>
  );
}

export function GestionTicketsApp({
  cupones,
  envios,
  vehiculos,
  onCambio,
}: {
  cupones: CuponCuenta[];
  envios: EnvioCuenta[];
  vehiculos: VehiculoSesion[];
  onCambio: () => void;
}) {
  const lotes = agruparLotes(cupones);

  return (
    <>
      <header className="app-saludo">
        <h1>Tickets y Descuentos</h1>
        <p>Regala o asigna tickets a otra persona y decide qué patentes pueden usarlos.</p>
      </header>
      {lotes.length > 0 ? (
        lotes.map(([loteId, tickets]) => <Pack key={loteId} loteId={loteId} tickets={tickets} vehiculos={vehiculos} onCambio={onCambio} />)
      ) : (
        <section className="app-pack-vacio">
          <h4>Aún no tienes tickets para repartir</h4>
          <p>Compra lavados sin patente y regálalos o asígnalos a tu familia o a tu equipo.</p>
          <ComprarAbierto />
        </section>
      )}
      {envios.length > 0 && <Enviados envios={envios} onCambio={onCambio} />}
      <TicketsYCuponesSection cupones={cupones} vehiculos={vehiculos} onAgregado={onCambio} enTarjetas />
    </>
  );
}
