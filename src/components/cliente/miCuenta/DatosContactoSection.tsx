"use client";

import { useState } from "react";
import { TELEFONO_FORMATO_MSG, fmtTelefono, formatTelefono, isValidTelefono } from "@/lib/helpers";
import { SORTEO_PREMIO } from "@/lib/sorteo/config";

const BTN_CHICO = { marginTop: 0, padding: "6px 10px", fontSize: 12.5 } as const;

async function enviar(body: Record<string, string>): Promise<{ ok: boolean; error?: string; sorteo?: boolean }> {
  try {
    const res = await fetch("/api/cliente/mi-cuenta/datos-contacto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...data } : { ok: false, error: data.error || "No se pudo guardar el cambio" };
  } catch {
    return { ok: false, error: "Sin conexión. Intenta de nuevo." };
  }
}

// "Mis datos": el cliente corrige su nombre y su teléfono (ver
// /api/cliente/mi-cuenta/datos-contacto). El correo solo se muestra: es con lo
// que entra y no se cambia desde acá.
export function DatosContactoSection({
  email,
  nombre,
  telefono,
  onActualizado,
}: {
  email: string;
  nombre: string | null;
  telefono: string | null;
  onActualizado: () => void;
}) {
  return (
    <>
      <h3 style={{ marginBottom: 12 }}>Mis datos</h3>
      <div className="card" style={{ marginBottom: 26, display: "grid", gap: 16 }}>
        <CampoEditable
          etiqueta="Nombre"
          valorActual={nombre}
          vacio="Sin nombre"
          inicial={nombre || ""}
          input={{ type: "text", autoComplete: "name", maxLength: 60, placeholder: "Tu nombre y apellido" }}
          preparar={(v) => (v.trim().length < 2 ? { error: "Escribe tu nombre" } : { body: { nombre: v.trim(), nombreAnterior: nombre || "" } })}
          onActualizado={onActualizado}
        />
        <div>
          <Etiqueta>Correo (con este entras a tu cuenta)</Etiqueta>
          <div style={{ fontSize: 15, marginTop: 4, wordBreak: "break-all" }}>{email}</div>
        </div>
        <CampoEditable
          etiqueta="Teléfono"
          valorActual={telefono ? fmtTelefono(telefono) : null}
          vacio="Sin teléfono"
          inicial={telefono || "+569"}
          input={{ type: "tel", inputMode: "tel", autoComplete: "tel", placeholder: "+56912345678" }}
          preparar={(v) => {
            const t = formatTelefono(v);
            return t && isValidTelefono(t) ? { body: { telefono: t } } : { error: TELEFONO_FORMATO_MSG };
          }}
          onActualizado={onActualizado}
        />
      </div>
    </>
  );
}

function Etiqueta({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 11, color: "var(--gray)", textTransform: "uppercase", letterSpacing: 0.8 }}>{children}</div>;
}

// Un dato con su botón Editar: `preparar` valida lo escrito y arma lo que se envía.
function CampoEditable({
  etiqueta,
  valorActual,
  vacio,
  inicial,
  input,
  preparar,
  onActualizado,
}: {
  etiqueta: string;
  valorActual: string | null;
  vacio: string;
  inicial: string;
  input: React.InputHTMLAttributes<HTMLInputElement>;
  preparar: (valor: string) => { body: Record<string, string> } | { error: string };
  onActualizado: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  // El dato completó la ficha: ya participa en el sorteo (ver datos-contacto).
  const [sorteo, setSorteo] = useState(false);

  async function guardar() {
    const listo = preparar(valor);
    if ("error" in listo) {
      setError(listo.error);
      return;
    }
    setEnviando(true);
    setError("");
    const r = await enviar(listo.body);
    setEnviando(false);
    if (!r.ok) {
      setError(r.error || "");
      return;
    }
    setEditando(false);
    setSorteo(!!r.sorteo);
    onActualizado();
  }

  return (
    <div>
      <Etiqueta>{etiqueta}</Etiqueta>
      {sorteo && (
        <div role="status" style={{ marginTop: 6, marginBottom: 8, fontSize: 14, fontWeight: 600, color: "var(--green)" }}>
          ¡Gracias por completar tu información! Ya estás participando por {SORTEO_PREMIO} gratis.
        </div>
      )}
      {editando ? (
        <>
          <div className="field" style={{ marginTop: 6, marginBottom: 8 }}>
            <input {...input} aria-label={etiqueta} value={valor} onChange={(e) => setValor(e.target.value)} autoFocus />
          </div>
          {error && <div className="err">{error}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" style={BTN_CHICO} onClick={guardar} disabled={enviando}>
              {enviando ? "Guardando..." : "Guardar"}
            </button>
            <button type="button" className="btn ghost" style={BTN_CHICO} onClick={() => setEditando(false)} disabled={enviando}>
              Cancelar
            </button>
          </div>
        </>
      ) : (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
          <span style={{ fontSize: 15 }}>{valorActual || <span style={{ color: "var(--gray)" }}>{vacio}</span>}</span>
          <button
            type="button"
            className="btn ghost"
            style={BTN_CHICO}
            onClick={() => {
              setValor(inicial);
              setError("");
              setEditando(true);
            }}
          >
            {valorActual ? "Editar" : "Agregar"}
          </button>
        </div>
      )}
    </div>
  );
}

