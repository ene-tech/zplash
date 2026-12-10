"use client";

import { useEffect, useRef, useState } from "react";
import { nombreZonaTimbre } from "@/lib/timbre/zonas";
import type { LlamadoTimbre } from "@/lib/timbre/llamados";

// Timbre por QR en cualquier pantalla del panel con sesión (mesón, tablet del
// local, admin): consulta cada pocos segundos y, mientras haya un llamado sin
// atender, suena un ding-dong cada SONAR_CADA_MS y muestra el aviso arriba de
// todo con "Atendido".
const CONSULTA_MS = 5000;
const SONAR_CADA_MS = 6000;

// Ding-dong con Web Audio: sin archivo de sonido que descargar.
function tocarTimbre(ctx: AudioContext) {
  const notas: [number, number][] = [
    [988, 0],
    [784, 0.45],
  ];
  for (const [frecuencia, inicio] of notas) {
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frecuencia;
    const t = ctx.currentTime + inicio;
    vol.gain.setValueAtTime(0.0001, t);
    vol.gain.exponentialRampToValueAtTime(0.9, t + 0.02);
    vol.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    osc.connect(vol).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 1.2);
  }
}

function hace(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  return min < 1 ? "recién" : `hace ${min} min`;
}

export default function TimbreAlerta() {
  const [llamados, setLlamados] = useState<LlamadoTimbre[]>([]);
  const [sonidoBloqueado, setSonidoBloqueado] = useState(false);
  const [sesionVencida, setSesionVencida] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  // Marcados "Atendido" en esta pantalla: una consulta que ya iba en camino no los revive.
  const atendidos = useRef(new Set<string>());

  // El navegador no deja sonar audio hasta que el usuario toca la página:
  // el contexto se crea (o se reanuda) con el primer toque.
  useEffect(() => {
    const desbloquear = () => {
      if (!ctxRef.current) ctxRef.current = new AudioContext();
      if (ctxRef.current.state === "suspended") ctxRef.current.resume();
      setSonidoBloqueado(false);
    };
    window.addEventListener("pointerdown", desbloquear);
    return () => window.removeEventListener("pointerdown", desbloquear);
  }, []);

  useEffect(() => {
    let cancelado = false;
    const cargar = async () => {
      try {
        const res = await fetch("/api/timbre", { cache: "no-store" });
        if (cancelado) return;
        setSesionVencida(res.status === 401);
        if (!res.ok) return;
        const { llamados: filas }: { llamados: LlamadoTimbre[] } = await res.json();
        if (!cancelado) setLlamados(filas.filter((l) => !atendidos.current.has(l.id)));
      } catch {
        // sin red: se reintenta en la próxima vuelta
      }
    };
    cargar();
    const id = setInterval(cargar, CONSULTA_MS);
    return () => {
      cancelado = true;
      clearInterval(id);
    };
  }, []);

  const hayLlamados = llamados.length > 0;
  useEffect(() => {
    if (!hayLlamados) return;
    const sonar = () => {
      const ctx = ctxRef.current;
      if (!ctx || ctx.state !== "running") {
        setSonidoBloqueado(true);
        return;
      }
      tocarTimbre(ctx);
    };
    sonar();
    const id = setInterval(sonar, SONAR_CADA_MS);
    return () => clearInterval(id);
  }, [hayLlamados]);

  if (sesionVencida) {
    return (
      <div role="alert" style={{ position: "fixed", top: 8, left: 8, right: 8, zIndex: 10000, maxWidth: 560, margin: "0 auto", background: "#000", color: "#fff", borderRadius: 8, padding: "8px 12px", textAlign: "center", fontSize: 14 }}>
        Sesión vencida: el timbre no suena en esta pantalla. Recarga e ingresa de nuevo.
      </div>
    );
  }

  if (!hayLlamados) return null;

  const atender = async (id: string) => {
    atendidos.current.add(id);
    setLlamados((prev) => prev.filter((l) => l.id !== id));
    try {
      const res = await fetch("/api/timbre", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      // No quedó marcado: que vuelva a aparecer en la próxima consulta.
      atendidos.current.delete(id);
    }
  };

  return (
    <div
      role="alert"
      style={{
        position: "fixed",
        top: 8,
        left: 8,
        right: 8,
        zIndex: 10000,
        display: "grid",
        gap: 8,
        maxWidth: 560,
        margin: "0 auto",
      }}
    >
      {llamados.map((l) => (
        <div
          key={l.id}
          style={{
            background: "var(--red)",
            color: "#fff",
            borderRadius: 12,
            padding: "12px 14px",
            display: "flex",
            alignItems: "center",
            gap: 12,
            boxShadow: "0 6px 24px rgba(0,0,0,.45)",
          }}
        >
          <span style={{ fontSize: 28 }}>🔔</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 17 }}>
              Cliente llamando en {nombreZonaTimbre(l.zona) ?? l.zona}
            </div>
            <div style={{ fontSize: 14, opacity: 0.95 }}>
              {[l.patente, l.mensaje, hace(l.creadoEn)].filter(Boolean).join(" · ")}
            </div>
          </div>
          <button type="button" className="btn secondary" style={{ width: "auto" }} onClick={() => atender(l.id)}>
            Atendido
          </button>
        </div>
      ))}
      {sonidoBloqueado && (
        <div style={{ background: "#000", color: "#fff", borderRadius: 8, padding: "6px 10px", fontSize: 13, textAlign: "center" }}>
          Toca la pantalla una vez para que el timbre pueda sonar.
        </div>
      )}
    </div>
  );
}
