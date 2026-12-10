"use client";

import { QRCodeSVG } from "qrcode.react";
import { usePushSubscription } from "@/hooks/usePushSubscription";
import { ZONAS_TIMBRE } from "@/lib/timbre/zonas";

const TEXTO_PUSH: Record<string, string> = {
  cargando: "Revisando...",
  "no-soportado": "Este navegador no admite notificaciones. En iPhone, primero agrega el panel a la pantalla de inicio.",
  inactivo: "Activar timbre en este celular",
  activo: "✓ Este celular recibe el timbre",
  error: "No se pudo activar. Revisa que hayas permitido las notificaciones.",
};

export default function TimbreQrs() {
  const { estado, activar } = usePushSubscription("/api/perfiles/push/suscribir");

  return (
    <div className="content" style={{ maxWidth: 900, margin: "0 auto", padding: 16 }}>
      <div className="no-print" style={{ display: "grid", gap: 10, marginBottom: 20 }}>
        <h2 style={{ margin: 0 }}>Timbre por QR</h2>
        <p className="hint" style={{ margin: 0 }}>
          Imprime un QR por zona. Cuando un cliente lo escanea y aprieta el botón, suena el timbre en toda pantalla del
          panel con sesión abierta y llega una notificación a los celulares activados acá.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            style={{ width: "auto" }}
            disabled={estado !== "inactivo" && estado !== "error"}
            onClick={activar}
          >
            {TEXTO_PUSH[estado]}
          </button>
          <button type="button" className="btn secondary" style={{ width: "auto" }} onClick={() => window.print()}>
            Imprimir QR
          </button>
          <a href="/admin/timbre/letreros" className="btn secondary" style={{ width: "auto" }}>
            Letreros de aspirado
          </a>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 16 }}>
        {Object.entries(ZONAS_TIMBRE).map(([clave, nombre]) => {
          const url = `https://zplash.cl/timbre/${clave}`;
          return (
            <div
              key={clave}
              style={{
                background: "#fff",
                color: "#111",
                borderRadius: 12,
                padding: 20,
                textAlign: "center",
                breakInside: "avoid",
                display: "grid",
                gap: 10,
                justifyItems: "center",
              }}
            >
              <div style={{ fontSize: 22, fontWeight: 800 }}>¿Necesitas ayuda?</div>
              <QRCodeSVG value={url} size={200} />
              <div style={{ fontSize: 16 }}>Escanea y te atendemos</div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{nombre}</div>
              <div style={{ fontSize: 12, color: "#555" }}>{url.replace("https://", "")}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
