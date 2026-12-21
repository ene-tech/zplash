"use client";

import { useState } from "react";
import { ALIAS_MAX, formatoPatente } from "@/lib/helpers";

// Alias de la patente ("Camioneta de Pedro"), para el cliente con flota que
// necesita saber de quién es cada vehículo (pedido del dueño, 21-dic-2026).
// Ver /api/cliente/mi-cuenta/alias-vehiculo. Vacío = sin alias.
//
// Controlado desde VehiculoCard (menú "⋮"), igual que QuitarVehiculo.
export function EditarAlias({
  patente,
  alias,
  abierto,
  onCerrar,
  onGuardado,
}: {
  patente: string;
  alias: string | null;
  abierto: boolean;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  // Montado solo abierto: cada apertura parte del alias guardado, no de lo que
  // quedó tipeado en una apertura cancelada.
  if (!abierto) return null;
  return <Formulario patente={patente} alias={alias} onCerrar={onCerrar} onGuardado={onGuardado} />;
}

function Formulario({
  patente,
  alias,
  onCerrar,
  onGuardado,
}: {
  patente: string;
  alias: string | null;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [valor, setValor] = useState(alias ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      const res = await fetch("/api/cliente/mi-cuenta/alias-vehiculo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente, alias: valor }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo guardar el alias");
        setGuardando(false);
        return;
      }
      setGuardando(false);
      onCerrar();
      onGuardado();
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
      setGuardando(false);
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 400 }}>
        <h3>Alias de la patente {formatoPatente(patente)}</h3>
        <div style={{ color: "var(--gray)", fontSize: 13, lineHeight: 1.5, marginBottom: 10 }}>
          Un nombre para reconocer este vehículo en tu cuenta, por ejemplo de quién es.
        </div>
        <div className="field" style={{ marginBottom: 8 }}>
          <input
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="Ej. Camioneta de Pedro"
            maxLength={ALIAS_MAX}
            autoFocus
            aria-label="Alias"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !guardando) guardar();
            }}
          />
        </div>
        {error && <div className="err">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="button" className="btn" onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
