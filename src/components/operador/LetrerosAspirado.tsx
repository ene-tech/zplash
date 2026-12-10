"use client";

/* eslint-disable @next/next/no-img-element -- letrero para imprimir: imágenes fijas de /public a tamaño de hoja */
import { QRCodeSVG } from "qrcode.react";
import { ZONAS_TIMBRE } from "@/lib/timbre/zonas";

// Letrero de cada puesto de aspirado, A4 horizontal: izquierda el afiche
// "Aspirado autoservicio" con el número del puesto y el QR del timbre;
// derecha el afiche de reglas. Los dos afiches son imágenes fijas
// (public/letreros/, el izquierdo hecho con scripts/generar-imagen-gemini.mts)
// y lo que cambia por puesto, número y QR, va encima, porque una IA de imagen
// no dibuja un QR escaneable.
const PUESTOS = Object.entries(ZONAS_TIMBRE).filter(([clave]) => clave.startsWith("aspirado-"));

// Recuadros vacíos del afiche izquierdo (848×1264 px), medidos sobre la imagen.
const ANCHO_IMG = 848;
const ALTO_IMG = 1264;
const CAJA_NUMERO = { x: 52, y: 268, w: 744, h: 179 };
const CAJA_QR = { x: 56, y: 807, w: 311, h: 311 };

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

function enPorcentaje(caja: { x: number; y: number; w: number; h: number }) {
  return {
    left: `${(caja.x / ANCHO_IMG) * 100}%`,
    top: `${(caja.y / ALTO_IMG) * 100}%`,
    width: `${(caja.w / ANCHO_IMG) * 100}%`,
    height: `${(caja.h / ALTO_IMG) * 100}%`,
  };
}

function Mitad({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", height: "100%" }}>
      {children}
    </div>
  );
}

function Letrero({ clave, nombre }: { clave: string; nombre: string }) {
  const numero = nombre.replace(/\D/g, "");
  const url = `https://zplash.cl/timbre/${clave}`;
  return (
    <div
      className="letrero"
      style={{
        width: "297mm",
        height: "210mm",
        background: "#0b0b0b",
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        margin: "0 auto 24px",
        boxShadow: "0 4px 20px rgba(0,0,0,.5)",
        overflow: "hidden",
      }}
    >
      <Mitad>
        <div style={{ position: "relative", height: "100%", aspectRatio: `${ANCHO_IMG} / ${ALTO_IMG}` }}>
          <img
            src="/letreros/aspirado-izquierda.png"
            alt="Aspirado autoservicio: ¿tienes un problema? Escanea el código"
            style={{ width: "100%", height: "100%", display: "block" }}
          />
          <div
            style={{
              position: "absolute",
              ...enPorcentaje(CAJA_NUMERO),
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#000",
              fontWeight: 900,
              fontSize: "24mm",
              lineHeight: 1,
            }}
          >
            {numero}
          </div>
          <div
            style={{
              position: "absolute",
              ...enPorcentaje(CAJA_QR),
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <QRCodeSVG value={url} size={240} style={{ width: "86%", height: "86%" }} />
          </div>
        </div>
      </Mitad>
      <Mitad>
        <img
          src="/letreros/aspirado-reglas.png"
          alt="Zona exclusiva de aspirado autoservicio: prohibido hacer mecánica o cambiar filtros"
          style={{ height: "100%", width: "100%", objectFit: "contain" }}
        />
      </Mitad>
    </div>
  );
}

export default function LetrerosAspirado() {
  return (
    <div className="letreros-hoja" style={{ padding: "16px 0" }}>
      <style>{ESTILOS_IMPRESION}</style>
      <div className="no-print" style={{ maxWidth: "297mm", margin: "0 auto 16px", display: "grid", gap: 10, padding: "0 16px" }}>
        <h2 style={{ margin: 0 }}>Letreros de aspirado</h2>
        <p className="hint" style={{ margin: 0 }}>
          Un letrero A4 horizontal por puesto ({PUESTOS.length}). Al imprimir, elige &quot;Gráficos de fondo&quot; activado
          para que salga el negro.
        </p>
        <button type="button" className="btn" style={{ width: "auto", justifySelf: "start" }} onClick={() => window.print()}>
          Imprimir letreros
        </button>
      </div>
      {PUESTOS.map(([clave, nombre]) => (
        <Letrero key={clave} clave={clave} nombre={nombre} />
      ))}
    </div>
  );
}
