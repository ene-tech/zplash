"use client";

import { useState } from "react";
import { ALIAS_MAX, isValidPatente, normPlate, PATENTE_FORMATO_MSG } from "@/lib/helpers";

// Suma un vehículo a la cuenta (sin plan todavía si es de cero) — ver
// /api/cliente/mi-cuenta/agregar-vehiculo. A diferencia de
// SolicitudCambioPatente, esto no reemplaza ningún vehículo existente: crea
// uno desde cero (mismo criterio que un alta por WhatsApp) o, si la patente
// ya existe pero está huérfana (sin dueño activo), la reclama para esta
// cuenta. Con dueño activo el backend igual la rechaza.
//
// `atajo`: la placa "+ Patente" junto a las patentes de Comprar en la app (ver
// .app-elegir), en vez del botón largo.
export function AgregarPatente({ onAgregado, atajo = false }: { onAgregado: (patente: string) => void; atajo?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [patente, setPatente] = useState("");
  // Opcional, para el cliente con flota ("Camioneta de Pedro"). La ficha nueva
  // lleva el nombre del dueño de la cuenta (ver agregar-vehiculo).
  const [alias, setAlias] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  if (!abierto) {
    if (atajo)
      return (
        <button type="button" aria-label="Agregar otra patente" onClick={() => setAbierto(true)}>
          <span className="patente-cl agregar">+ Patente</span>
        </button>
      );
    return (
      <button type="button" className="btn ghost" style={{ padding: "6px 10px", fontSize: 12.5 }} onClick={() => setAbierto(true)}>
        + Agregar Vehiculo - Inscribir Nueva Patente
      </button>
    );
  }

  function cerrar() {
    setAbierto(false);
    setPatente("");
    setAlias("");
    setError("");
  }

  async function agregar() {
    if (!isValidPatente(patente)) {
      setError(PATENTE_FORMATO_MSG);
      return;
    }
    setError("");
    setEnviando(true);
    try {
      const res = await fetch("/api/cliente/mi-cuenta/agregar-vehiculo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente: normPlate(patente), alias }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo agregar la patente");
        setEnviando(false);
        return;
      }
      setEnviando(false);
      cerrar();
      onAgregado(normPlate(patente));
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
      setEnviando(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: atajo ? undefined : 320 }}>
      <div className="field" style={{ marginBottom: 8 }}>
        <label>Patente</label>
        <input
          value={patente}
          onChange={(e) => {
            setPatente(e.target.value.toUpperCase());
            setError("");
          }}
          placeholder="Ej. AB1234"
          maxLength={6}
          autoFocus={atajo}
          style={{ textTransform: "uppercase" }}
        />
      </div>
      <div className="field" style={{ marginBottom: 8 }}>
        <label>Alias (opcional)</label>
        <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Ej. Camioneta de Pedro" maxLength={ALIAS_MAX} />
      </div>
      {error && <div className="err">{error}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn" style={{ marginTop: 0, padding: "6px 10px", fontSize: 12.5 }} onClick={agregar} disabled={enviando}>
          {enviando ? "Agregando..." : "Agregar"}
        </button>
        <button
          type="button"
          className="btn ghost"
          style={{ marginTop: 0, padding: "6px 10px", fontSize: 12.5 }}
          onClick={cerrar}
          disabled={enviando}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
