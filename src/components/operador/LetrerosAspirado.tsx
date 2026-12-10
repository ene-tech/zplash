"use client";

/* eslint-disable @next/next/no-img-element -- letrero para imprimir: imagen fija de /public a tamaño de hoja */
import { QRCodeSVG } from "qrcode.react";
import { ZONAS_TIMBRE } from "@/lib/timbre/zonas";

// Letrero de cada puesto de aspirado: izquierda el número del puesto + "Aspirado
// autoservicio" + QR del timbre con sus instrucciones; derecha el afiche de reglas
// (public/letreros/aspirado-reglas.png). Una hoja A4 horizontal por puesto.
const AMARILLO = "#f7b500";
const PUESTOS = Object.entries(ZONAS_TIMBRE).filter(([clave]) =>
  clave.startsWith("aspirado-"),
);

const ESTILOS_IMPRESION = `
@page { size: A4 landscape; margin: 0; }
@media print {
  html, body { background: #000 !important; margin: 0 !important; padding: 0 !important; }
  .letreros-hoja { padding: 0 !important; }
  .letrero { margin: 0 !important; box-shadow: none !important; height: 209mm !important; break-after: page; }
  .letrero:last-child { break-after: auto; }
}
.letrero, .letrero * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

function Letrero({ clave, nombre }: { clave: string; nombre: string }) {
  const numero = nombre.replace(/\D/g, "");
  const url = `https://zplash.cl/timbre/${clave}`;
  return (
    <div
      className="letrero"
      style={{
        width: "297mm",
        height: "210mm",
        background: "#000",
        color: "#fff",
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        margin: "0 auto 24px",
        boxShadow: "0 4px 20px rgba(0,0,0,.5)",
        overflow: "hidden",
        fontFamily: "inherit",
      }}
    >
      {/* Izquierda: zona + QR del timbre */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-evenly",
          padding: "10mm 10mm 9mm",
          borderRight: `1.2mm solid ${AMARILLO}`,
          textAlign: "center",
        }}
      >
        <div style={{ display: "grid", justifyItems: "center", gap: "4mm" }}>
          <div style={{ lineHeight: 1.02 }}>
            <div style={{ fontSize: "19mm", fontWeight: 900, color: AMARILLO }}>
              ASPIRADO
            </div>
            <div
              style={{
                fontSize: "12.5mm",
                fontWeight: 900,
                letterSpacing: "0.5mm",
              }}
            >
              AUTOSERVICIO
            </div>
          </div>
          <div
            style={{
              background: AMARILLO,
              color: "#000",
              borderRadius: "4mm",
              padding: "0 10mm",
              fontSize: "24mm",
              whiteSpace: "nowrap",
              fontWeight: 900,
              lineHeight: 1.1,
            }}
          >
            {numero}
          </div>
        </div>
        <div
          style={{
            fontSize: "6.5mm",
            fontWeight: 900,
            color: AMARILLO,
            lineHeight: 1.25,
          }}
        >
          <div>¿Tienes un problema?</div>
          <div>¿No quedaste conforme?</div>
          <div>¿Necesitas asistencia?</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6mm" }}>
          <div
            style={{
              background: "#fff",
              padding: "3mm",
              borderRadius: "3mm",
              lineHeight: 0,
            }}
          >
            <QRCodeSVG
              value={url}
              size={240}
              style={{ width: "62mm", height: "62mm" }}
            />
          </div>
          <div style={{ textAlign: "left", maxWidth: "66mm" }}>
            <div
              style={{
                display: "grid",
                gap: "1.5mm",
                fontSize: "4.8mm",
                fontWeight: 700,
                lineHeight: 1.25,
              }}
            >
              {[
                "Escanea el código",
                "Escribe tu patente",
                "Un operador vendrá a este puesto",
              ].map((paso, i) => (
                <div
                  key={paso}
                  style={{
                    display: "flex",
                    gap: "2mm",
                    alignItems: "baseline",
                  }}
                >
                  <span style={{ color: AMARILLO, fontWeight: 900 }}>
                    {i + 1}.
                  </span>
                  <span>{paso}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Derecha: afiche de reglas */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        <img
          src="/letreros/aspirado-reglas.png"
          alt="Zona exclusiva de aspirado autoservicio: prohibido hacer mecánica o cambiar filtros"
          style={{ height: "100%", width: "100%", objectFit: "contain" }}
        />
      </div>
    </div>
  );
}

export default function LetrerosAspirado() {
  return (
    <div className="letreros-hoja" style={{ padding: "16px 0" }}>
      <style>{ESTILOS_IMPRESION}</style>
      <div
        className="no-print"
        style={{
          maxWidth: "297mm",
          margin: "0 auto 16px",
          display: "grid",
          gap: 10,
          padding: "0 16px",
        }}
      >
        <h2 style={{ margin: 0 }}>Letreros de aspirado</h2>
        <p className="hint" style={{ margin: 0 }}>
          Un letrero A4 horizontal por puesto ({PUESTOS.length}). Al imprimir,
          elige &quot;Gráficos de fondo&quot; activado para que salga el negro.
        </p>
        <button
          type="button"
          className="btn"
          style={{ width: "auto", justifySelf: "start" }}
          onClick={() => window.print()}
        >
          Imprimir letreros
        </button>
      </div>
      {PUESTOS.map(([clave, nombre]) => (
        <Letrero key={clave} clave={clave} nombre={nombre} />
      ))}
    </div>
  );
}
