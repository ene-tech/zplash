"use client";

import { useState } from "react";

// /timbre/[zona]: el cliente pone su patente y suena el timbre en el mesón.
// El servidor solo acepta patentes que pasaron por el mesón en la última hora
// (ver /api/timbre); el comentario es opcional.
export default function BotonTimbre({ zona, nombreZona }: { zona: string; nombreZona: string }) {
  const [patente, setPatente] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  const [err, setErr] = useState("");
  const patenteLimpia = patente.replace(/[^A-Z0-9]/g, "");

  async function llamar() {
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/timbre", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zona, patente: patenteLimpia, mensaje }),
      });
      const data: { ok: boolean; error?: string } = await res.json();
      if (data.ok) setListo(true);
      else setErr(data.error || "No pudimos avisar. Acércate al mesón.");
    } catch {
      setErr("Sin conexión. Acércate al mesón y te atendemos.");
    }
    setEnviando(false);
  }

  if (listo) {
    return (
      <>
        <h2>🔔 Ya avisamos al equipo</h2>
        <p className="hint">Un operador va en camino a {nombreZona}. Espéranos ahí, por favor.</p>
      </>
    );
  }

  return (
    <>
      <h2>¿Tuviste un problema?</h2>
      <p className="hint">Escribe tu patente y un operador irá a {nombreZona} a ayudarte.</p>
      <div className="card" style={{ width: "100%" }}>
        <div className="field">
          <label htmlFor="timbre-patente">Patente</label>
          <input
            id="timbre-patente"
            value={patente}
            onChange={(e) => setPatente(e.target.value.toUpperCase())}
            placeholder="ABCD12"
            autoCapitalize="characters"
            maxLength={8}
            disabled={enviando}
          />
        </div>
        <div className="field">
          <label htmlFor="timbre-mensaje">¿Qué pasó? (opcional)</label>
          <input
            id="timbre-mensaje"
            value={mensaje}
            onChange={(e) => setMensaje(e.target.value)}
            placeholder="Ej: la aspiradora no funciona"
            maxLength={200}
            disabled={enviando}
          />
        </div>
        <button
          type="button"
          className="btn"
          style={{ fontSize: 20, padding: "18px 16px", width: "100%" }}
          disabled={enviando || patenteLimpia.length < 5}
          onClick={llamar}
        >
          {enviando ? "Avisando..." : "🔔 Llamar a un operador"}
        </button>
        <div className="err" role="alert">
          {err}
        </div>
      </div>
    </>
  );
}
