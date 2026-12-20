"use client";

import { useEffect, useId, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

// Ticket "Admit One" (21st.dev), el diseño que el dueño pidió el 20-dic-2026
// para mostrar SIEMPRE los descuentos. Es una versión liviana del original:
// la misma forma, colores y textura, sin su biblioteca de shaders (unas 1.300
// líneas) ni la inclinación con el mouse, que en el teléfono no existe.
// Las medidas van en proporción al ancho, sobre el original de 741 x 425.

const ANCHO = 741;
const ALTO = 425;
const TROQUEL = 562;
const NARANJO = "#ef671c";

/** Contorno con las esquinas y las dos muescas mordidas, en fracciones de 1. */
const CONTORNO = (() => {
  const x = (n: number) => (n / ANCHO).toFixed(5);
  const y = (n: number) => (n / ALTO).toFixed(5);
  const [r, n] = [25, 21];
  const arco = (radio: number, hx: number, hy: number) => `A ${x(radio)} ${y(radio)} 0 0 0 ${x(hx)} ${y(hy)}`;
  return [
    `M ${x(r)} 0 L ${x(TROQUEL - n)} 0`,
    arco(n, TROQUEL + n, 0),
    `L ${x(ANCHO - r)} 0`,
    arco(r, ANCHO, r),
    `L 1 ${y(ALTO - r)}`,
    arco(r, ANCHO - r, ALTO),
    `L ${x(TROQUEL + n)} 1`,
    arco(n, TROQUEL - n, ALTO),
    `L ${x(r)} 1`,
    arco(r, 0, ALTO - r),
    `L 0 ${y(r)}`,
    arco(r, r, 0),
    "Z",
  ].join(" ");
})();

const VERTICES = "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }";
/** Trama de puntos al azar sobre ondas que se deforman: los parámetros "warp"
 * y "random" del original, con sus colores. */
const TRAMA = `
precision highp float;
uniform vec2 u_px;
uniform float u_t;
float hash21(vec2 p) {
  p = fract(p * vec2(0.3183099, 0.3678794)) + 0.1;
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}
void main() {
  vec2 c = floor(gl_FragCoord.xy - .5 * u_px) + .5;
  vec2 uv = (c / u_px.x * ${ANCHO}. + .5) * .003;
  for (float i = 1.; i < 6.; i++) {
    uv.x += .6 / i * cos(i * 2.5 * uv.y + u_t);
    uv.y += .6 / i * cos(i * 1.5 * uv.x + u_t);
  }
  float onda = smoothstep(.02, 1., .15 / max(.001, abs(sin(u_t - uv.y - uv.x))));
  gl_FragColor = vec4(mix(vec3(.937, .404, .110), vec3(1., .776, .569), step(hash21(c), onda)), 1.);
}`;

/** Dibuja la trama en un canvas. Se detiene fuera de pantalla, y queda quieta
 * si el teléfono pide menos movimiento. Sin WebGL queda el naranjo liso. */
function Textura() {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const div = caja.current;
    if (!div) return;
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    if (!gl) return;
    const programa = gl.createProgram();
    for (const [tipo, codigo] of [
      [gl.VERTEX_SHADER, VERTICES],
      [gl.FRAGMENT_SHADER, TRAMA],
    ] as const) {
      const s = gl.createShader(tipo);
      if (!s) return;
      gl.shaderSource(s, codigo);
      gl.compileShader(s);
      gl.attachShader(programa, s);
    }
    gl.linkProgram(programa);
    if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) return;
    gl.useProgram(programa);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(programa, "p");
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    const uPx = gl.getUniformLocation(programa, "u_px");
    const uT = gl.getUniformLocation(programa, "u_t");

    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "display:block;width:100%;height:100%";
    div.append(canvas);

    let t = 0;
    const pintar = () => {
      gl.uniform1f(uT, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const medir = new ResizeObserver(() => {
      const escala = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(div.clientWidth * escala));
      canvas.height = Math.max(1, Math.round(div.clientHeight * escala));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uPx, canvas.width, canvas.height);
      pintar();
    });
    medir.observe(div);

    // La onda es lenta: 20 cuadros por segundo alcanzan y cuidan la batería.
    let cuadro = 0;
    let ultimo = 0;
    const mover = (ahora: number) => {
      cuadro = requestAnimationFrame(mover);
      if (ahora - ultimo < 50) return;
      t += Math.min(ahora - ultimo, 100) * 0.0002;
      ultimo = ahora;
      pintar();
    };
    const visible = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(cuadro);
      if (e.isIntersecting && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) cuadro = requestAnimationFrame(mover);
    });
    visible.observe(div);

    return () => {
      cancelAnimationFrame(cuadro);
      visible.disconnect();
      medir.disconnect();
      // El navegador permite pocos contextos a la vez: se suelta al salir.
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  }, []);
  return <div ref={caja} className="absolute inset-0" />;
}

/** Letra del talón: grande, pero que el texto quepa en el alto del ticket. */
const letraTalon = (texto: string) => `${Math.min(9.1, 46 / (Math.max(1, texto.length) * 0.7)).toFixed(2)}cqw`;

export function AdmitOneTicket({
  encabezado,
  titulo,
  pie,
  talon,
  marcaAgua,
  className,
}: {
  /** Renglones chicos de arriba. */
  encabezado: string[];
  /** Renglones grandes. El primero manda. */
  titulo: string[];
  /** Renglones de abajo. */
  pie: string[];
  /** Texto vertical del talón. */
  talon: string;
  /** Detrás del talón, gigante y suave. */
  marcaAgua: string;
  className?: string;
}) {
  const id = useId();
  const talonX: CSSProperties = { left: `${(TROQUEL / ANCHO) * 100}%`, right: 0 };
  return (
    <span className={cn("@container block w-full", className)}>
      <svg width="0" height="0" aria-hidden className="absolute">
        <clipPath id={id} clipPathUnits="objectBoundingBox">
          <path d={CONTORNO} />
        </clipPath>
      </svg>
      <span
        className="relative block w-full overflow-hidden text-left text-[#3a1d0d] select-none"
        style={{ aspectRatio: `${ANCHO} / ${ALTO}`, clipPath: `url(#${id})`, background: NARANJO }}
      >
        <Textura />
        <span
          aria-hidden
          className="absolute inset-y-0 w-px"
          style={{ left: talonX.left, backgroundImage: "repeating-linear-gradient(to bottom, #5a352099 0 1.2cqw, transparent 1.2cqw 2.4cqw)" }}
        />
        <span
          aria-hidden
          className="absolute inset-y-0 grid place-items-center text-[19.4cqw] leading-none font-bold tracking-[-0.04em] text-[#ffdcbe] opacity-60"
          style={talonX}
        >
          <span className="[writing-mode:vertical-rl]">{marcaAgua}</span>
        </span>
        <span className="absolute inset-y-0 left-0 flex flex-col py-[6.4cqw] pr-[3cqw] pl-[6.4cqw]" style={{ width: talonX.left }}>
          <span className="text-[3.6cqw] leading-[1.35] font-semibold tracking-[0.016em] uppercase">
            {encabezado.map((x) => (
              <span key={x} className="block">
                {x}
              </span>
            ))}
          </span>
          <span className="my-auto block uppercase">
            {titulo.map((x, i) => (
              <span
                key={x}
                className={cn("block font-bold tracking-[-0.02em] [word-spacing:0.12em]", i ? "text-[6.4cqw] leading-[1.1]" : "text-[13.5cqw] leading-[1.02]")}
              >
                {x}
              </span>
            ))}
          </span>
          <span className="text-[3.3cqw] leading-[1.35] font-semibold">
            {pie.map((x) => (
              <span key={x} className="block">
                {x}
              </span>
            ))}
          </span>
        </span>
        <span className="absolute inset-y-0 grid place-items-center font-semibold whitespace-nowrap uppercase opacity-90" style={talonX}>
          <span className="[writing-mode:vertical-rl]" style={{ fontSize: letraTalon(talon) }}>
            {talon}
          </span>
        </span>
      </span>
    </span>
  );
}
