"use client";

import { Inter } from "next/font/google";
import { QRCodeSVG } from "qrcode.react";
import { formatoPatente } from "@/lib/helpers";
import { ZONAS_TIMBRE } from "@/lib/timbre/zonas";

// Letrero de cada puesto de aspirado, A4 horizontal: izquierda (negro) el
// timbre por QR del puesto, derecha (amarillo) las reglas del aspirado.
// Todo el texto va en código (Inter, la grotesca de la paleta que eligió el
// usuario) y los íconos son máscaras sacadas de afiches hechos con Gemini
// (scripts/generar-imagen-gemini.mts), pintadas acá con los colores exactos.
// Número, QR y placa de ejemplo también en código: una IA de imagen no dibuja
// un QR escaneable.
const inter = Inter({ subsets: ["latin"], weight: ["600", "700", "800"] });

const PUESTOS = Object.entries(ZONAS_TIMBRE).filter(([clave]) =>
  clave.startsWith("aspirado-"),
);

const AMARILLO = "#f5c400";
const ROJO = "#a3171c";
const NEGRO = "#0d0d0d";
const GRIS = "#a9abae";
const GRIS_CLARO = "#e3e4e6";
// Degradados con el punto de luz en el centro de la hoja (borde interior de cada mitad).
const FONDO_NEGRO = "radial-gradient(ellipse 130% 85% at 100% 50%, #333 0%, #1a1a1a 50%, #070707 100%)";
const FONDO_AMARILLO = "radial-gradient(ellipse 130% 85% at 0% 50%, #ffd83a 0%, #f5c400 50%, #dcad00 100%)";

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

// Ícono = máscara PNG (public/letreros/iconos) pintada con `color`.
const ICONOS = {
  "izq-aspiradora": [175, 152],
  "izq-auto": [218, 105],
  "izq-senora": [102, 161],
  "izq-celular": [64, 105],
  "izq-operador": [86, 95],
  "der-llave-negro": [151, 150],
  "der-llave-rojo": [151, 150],
  "der-filtro-negro": [150, 150],
  "der-filtro-rojo": [150, 150],
} as const;

function Icono({
  nombre,
  color,
  alto,
}: {
  nombre: keyof typeof ICONOS;
  color: string;
  alto: string;
}) {
  const [w, h] = ICONOS[nombre];
  const url = `url(/letreros/iconos/${nombre}.png)`;
  return (
    <span
      aria-hidden
      style={{
        display: "block",
        height: alto,
        aspectRatio: `${w} / ${h}`,
        backgroundColor: color,
        WebkitMaskImage: url,
        maskImage: url,
        WebkitMaskSize: "100% 100%",
        maskSize: "100% 100%",
      }}
    />
  );
}

// Círculo de prohibido: el círculo rojo y el dibujo negro son dos máscaras superpuestas.
function Prohibido({ dibujo }: { dibujo: "llave" | "filtro" }) {
  return (
    <div style={{ position: "relative", height: "22mm" }}>
      <Icono nombre={`der-${dibujo}-negro`} color={NEGRO} alto="22mm" />
      <div style={{ position: "absolute", inset: 0 }}>
        <Icono nombre={`der-${dibujo}-rojo`} color={ROJO} alto="22mm" />
      </div>
    </div>
  );
}

type Lado = "izq" | "der";

// Línea separadora que llega hasta el centro de la hoja: junto con la de la otra
// mitad (misma altura) se ve una sola línea de lado a lado que solo cambia de color.
function LineaAlCentro({ lado, color }: { lado: Lado; color: string }) {
  return (
    <div
      style={{
        alignSelf: "stretch",
        height: "0.6mm",
        background: color,
        opacity: 0.85,
        [lado === "izq" ? "marginLeft" : "marginRight"]: "18.25mm",
      }}
    />
  );
}

// Mitad de la hoja: título, línea, bloque del medio, línea, bloque de abajo. Los dos
// bloques reparten el alto en partes iguales, así las líneas de las dos mitades
// quedan a la misma altura aunque el contenido sea distinto.
function Columna({
  lado,
  colorLinea,
  titulo,
  medio,
  abajo,
}: {
  lado: Lado;
  colorLinea: string;
  titulo: React.ReactNode;
  medio: React.ReactNode;
  abajo: React.ReactNode;
}) {
  const tramo = {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
  } as const;
  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
      }}
    >
      {titulo}
      <div style={{ height: "7mm" }} />
      <LineaAlCentro lado={lado} color={colorLinea} />
      <div style={tramo}>{medio}</div>
      <LineaAlCentro lado={lado} color={colorLinea} />
      <div style={tramo}>{abajo}</div>
    </div>
  );
}

// Frase "ZONA EXCLUSIVA / ASPIRADO AUTOSERVICIO" partida justo en el cambio de
// color: la mitad izquierda se apoya contra el centro y la derecha sigue desde ahí,
// las dos líneas al mismo tamaño y a la misma altura en ambos lados.
function Titulo({
  lado,
  arriba,
  abajo,
  color,
}: {
  lado: Lado;
  arriba: string;
  abajo: string;
  color: string;
}) {
  const linea = {
    color,
    fontWeight: 800,
    fontSize: "14mm",
    lineHeight: 1,
    letterSpacing: "-0.01em",
    whiteSpace: "nowrap",
  } as const;
  return (
    <div
      style={{
        alignSelf: "stretch",
        textAlign: lado === "izq" ? "right" : "left",
        [lado === "izq" ? "paddingRight" : "paddingLeft"]: "3.5mm",
        display: "grid",
        gap: "3mm",
      }}
    >
      <div style={linea}>{arriba}</div>
      <div style={linea}>{abajo}</div>
    </div>
  );
}

function LadoIzquierdo({ numero, url }: { numero: string; url: string }) {
  const pregunta = {
    color: GRIS,
    fontWeight: 700,
    fontSize: "4.4mm",
    lineHeight: 1.2,
    marginTop: "3mm",
  } as const;
  const paso = { display: "flex", alignItems: "center", gap: "3mm" } as const;
  const numPaso = {
    color: AMARILLO,
    fontWeight: 800,
    fontSize: "9mm",
    lineHeight: 1,
    width: "6mm",
  } as const;
  const textoPaso = {
    color: GRIS,
    fontWeight: 700,
    fontSize: "4.6mm",
  } as const;
  return (
    <div
      style={{
        position: "relative",
        height: "100%",
        background: FONDO_NEGRO,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: "9mm",
          left: "12mm",
          width: "13mm",
          height: "13mm",
          borderRadius: "2mm",
          background: AMARILLO,
          color: "#000",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 800,
          fontSize: "8.5mm",
          lineHeight: 1,
        }}
      >
        {numero}
      </div>

      <div
        style={{
          height: "100%",
          padding: "26mm 0 16mm",
          boxSizing: "border-box",
        }}
      >
        <Columna
          lado="izq"
          colorLinea={AMARILLO}
          titulo={
            <Titulo
              lado="izq"
              arriba="ZONA"
              abajo="ASPIRADO"
              color={AMARILLO}
            />
          }
          medio={
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 36mm)",
                alignItems: "end",
              }}
            >
              {(
                [
                  ["izq-aspiradora", "¿Tienes un", "problema?"],
                  ["izq-auto", "¿No quedaste", "conforme?"],
                  ["izq-senora", "¿Necesitas", "asistencia?"],
                ] as const
              ).map(([icono, l1, l2]) => (
                <div
                  key={icono}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                  }}
                >
                  <div
                    style={{
                      height: "21mm",
                      display: "flex",
                      alignItems: "flex-end",
                    }}
                  >
                    <Icono
                      nombre={icono}
                      color={AMARILLO}
                      alto={icono === "izq-auto" ? "13mm" : "20mm"}
                    />
                  </div>
                  <div style={pregunta}>
                    {l1}
                    <br />
                    {l2}
                  </div>
                </div>
              ))}
            </div>
          }
          abajo={
            <div style={{ display: "flex", alignItems: "center", gap: "6mm" }}>
              <div
                style={{
                  background: GRIS_CLARO,
                  borderRadius: "3mm",
                  padding: "2.5mm",
                  lineHeight: 0,
                }}
              >
                <QRCodeSVG
                  value={url}
                  size={220}
                  bgColor={GRIS_CLARO}
                  fgColor="#111"
                  // La Z de la marca al centro: nivel H (30% de corrección) para que siga escaneando.
                  level="H"
                  imageSettings={{ src: "/letreros/z-zplash.png", width: 56, height: 63, excavate: true }}
                  style={{ width: "40mm", height: "40mm" }}
                />
              </div>
              <div style={{ display: "grid", gap: "3.5mm", textAlign: "left" }}>
                <div style={paso}>
                  <span style={numPaso}>1</span>
                  <div
                    style={{
                      width: "13mm",
                      display: "flex",
                      justifyContent: "center",
                    }}
                  >
                    <Icono nombre="izq-celular" color={AMARILLO} alto="11mm" />
                  </div>
                  <span style={textoPaso}>Escanea</span>
                </div>
                <div style={paso}>
                  <span style={numPaso}>2</span>
                  {/* Placa de ejemplo, como la patente de la web (ver @/components/cliente/Patente). */}
                  <span
                    style={{
                      width: "13mm",
                      boxSizing: "border-box",
                      textAlign: "center",
                      background: GRIS_CLARO,
                      color: "#141414",
                      border: "0.45mm solid #141414",
                      borderRadius: "1mm",
                      outline: `0.25mm solid ${GRIS}`,
                      fontFamily:
                        '"Helvetica Neue", Helvetica, Arial, sans-serif',
                      fontWeight: 700,
                      fontSize: "2.1mm",
                      letterSpacing: "0.04em",
                      padding: "1.2mm 0",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {formatoPatente("ABCD12")}
                  </span>
                  <span style={textoPaso}>Ingresa tu patente</span>
                </div>
                <div style={paso}>
                  <span style={numPaso}>3</span>
                  <div
                    style={{
                      width: "13mm",
                      display: "flex",
                      justifyContent: "center",
                    }}
                  >
                    <Icono nombre="izq-operador" color={AMARILLO} alto="10mm" />
                  </div>
                  <span style={textoPaso}>Te asistimos</span>
                </div>
              </div>
            </div>
          }
        />
      </div>
    </div>
  );
}

function LadoDerecho() {
  const banda = {
    background: ROJO,
    color: AMARILLO,
    fontWeight: 800,
    width: "112mm",
    padding: "1.6mm 0",
    lineHeight: 1.15,
  } as const;
  return (
    <div
      style={{
        position: "relative",
        height: "100%",
        background: FONDO_AMARILLO,
        overflow: "hidden",
        color: NEGRO,
      }}
    >
      <div
        style={{
          height: "100%",
          padding: "26mm 0 16mm",
          boxSizing: "border-box",
        }}
      >
        <Columna
          lado="der"
          colorLinea={NEGRO}
          titulo={
            <Titulo
              lado="der"
              arriba="EXCLUSIVA"
              abajo="AUTOSERVICIO"
              color={NEGRO}
            />
          }
          medio={
            <div
              style={{ display: "grid", justifyItems: "center", gap: "3.5mm" }}
            >
              <div
                style={{ ...banda, fontSize: "7mm", letterSpacing: "0.04em" }}
              >
                PROHIBIDO
              </div>
              <div
                style={{ display: "flex", alignItems: "center", gap: "6mm" }}
              >
                <Prohibido dibujo="llave" />
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "5.6mm",
                    lineHeight: 1.2,
                  }}
                >
                  hacer mecánica
                  <br />o cambiar filtros
                </div>
                <Prohibido dibujo="filtro" />
              </div>
            </div>
          }
          abajo={
            <div
              style={{ display: "grid", justifyItems: "center", gap: "2.5mm" }}
            >
              <div style={{ fontWeight: 700, fontSize: "6mm" }}>
                Al terminar de aspirar,
              </div>
              <div style={{ ...banda, fontSize: "5.4mm" }}>
                cede el puesto al siguiente cliente.
              </div>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: "11mm",
                  lineHeight: 1,
                  marginTop: "8mm",
                }}
              >
                ¡Gracias!
              </div>
            </div>
          }
        />
      </div>
    </div>
  );
}

function Letrero({ clave, nombre }: { clave: string; nombre: string }) {
  return (
    <div
      className={`letrero ${inter.className}`}
      style={{
        width: "297mm",
        height: "210mm",
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        margin: "0 auto 24px",
        boxShadow: "0 4px 20px rgba(0,0,0,.5)",
        overflow: "hidden",
      }}
    >
      <LadoIzquierdo
        numero={nombre.replace(/\D/g, "")}
        url={`https://zplash.cl/timbre/${clave}`}
      />
      <LadoDerecho />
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
