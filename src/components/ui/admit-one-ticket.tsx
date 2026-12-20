"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Ticket "Admit One" (21st.dev), el diseño que el dueño pidió el 20-dic-2026
// para mostrar SIEMPRE los descuentos, con los colores y las medidas de la app.
// Del original quedan la forma (esquinas mordidas, talón troquelado) y la trama
// que se mueve; no su biblioteca de shaders (unas 1.300 líneas) ni la
// inclinación con el mouse, que en el teléfono no existe.

const TALON = 78;

/** Recorta las cuatro esquinas y las dos muescas del troquel. Cada pieza trae
 * un solo mordisco; se montan un poco para que no se vea la unión. */
const FORMA = (["top", "bottom"] as const)
  .flatMap((lado) => {
    const y = lado === "top" ? "0" : "100%";
    const pieza = (radio: number, x: string, desde: string, ancho: string) =>
      `radial-gradient(circle ${radio}px at ${x} ${y}, #0000 96%, #000) ${desde} ${lado} 0 / ${ancho} 51% no-repeat`;
    return [
      pieza(10, "0", "left 0", "40%"),
      pieza(9, "100%", `right ${TALON}px`, `calc(62% - ${TALON}px)`),
      pieza(9, "0", `right ${TALON / 2 - 1}px`, `${TALON / 2 + 1}px`),
      pieza(10, "100%", "right 0", `${TALON / 2}px`),
    ];
  })
  .join(", ");

const VERTICES = "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }";
/** Trama de puntos al azar sobre ondas que se deforman (los parámetros "warp" y
 * "random" del original), en el dorado de la marca y su tono claro. */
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
  vec2 uv = (c / u_px.x * 741. + .5) * .003;
  for (float i = 1.; i < 6.; i++) {
    uv.x += .6 / i * cos(i * 2.5 * uv.y + u_t);
    uv.y += .6 / i * cos(i * 1.5 * uv.x + u_t);
  }
  float onda = smoothstep(.02, 1., .15 / max(.001, abs(sin(u_t - uv.y - uv.x))));
  gl_FragColor = vec4(mix(vec3(1., .780, .173), vec3(1., .925, .659), step(hash21(c), onda)), 1.);
}`;

/** Pinta la trama dentro de `div` y devuelve cómo sacarla. Sin WebGL no pinta
 * nada y queda el dorado liso. */
function pintarTrama(div: HTMLElement): (() => void) | undefined {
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
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) cuadro = requestAnimationFrame(mover);

  const sacar = () => {
    cancelAnimationFrame(cuadro);
    medir.disconnect();
    canvas.remove();
  };
  // Si el teléfono suelta el contexto, el canvas quedaría en negro.
  canvas.addEventListener("webglcontextlost", sacar);
  return () => {
    sacar();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}

/** El teléfono permite pocos contextos WebGL a la vez (unos 8) y puede haber
 * más tickets que eso: cada uno tiene el suyo solo mientras está en pantalla. */
function Textura() {
  const caja = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const div = caja.current;
    if (!div) return;
    let sacar: (() => void) | undefined;
    const visible = new IntersectionObserver((cambios) => {
      sacar?.();
      sacar = cambios[cambios.length - 1].isIntersecting ? pintarTrama(div) : undefined;
    });
    visible.observe(div);
    return () => {
      visible.disconnect();
      sacar?.();
    };
  }, []);
  return <span ref={caja} className="absolute inset-0" />;
}

export function AdmitOneTicket({
  talon,
  marcaAgua,
  children,
}: {
  /** Texto vertical del talón. Si es largo, sigue en otra columna. */
  talon: string;
  /** Detrás del talón, grande y suave. */
  marcaAgua: ReactNode;
  children: ReactNode;
}) {
  return (
    <span className="relative flex w-full bg-[#ffc72c] text-left text-[#1a1815]" style={{ mask: FORMA, WebkitMask: FORMA }}>
      <Textura />
      <span className="relative flex min-w-0 flex-1 flex-col py-[13px] pr-2 pl-4">{children}</span>
      <span
        className="relative grid shrink-0 place-items-center overflow-hidden border-l-2 border-dashed border-[#1a1815]/40"
        style={{ width: TALON }}
      >
        <span aria-hidden className="absolute inset-0 grid place-items-center text-[#fff8e1] opacity-70 [writing-mode:vertical-rl]">
          {marcaAgua}
        </span>
        <span
          className={cn(
            "relative max-h-[112px] text-center leading-tight font-extrabold break-all [writing-mode:vertical-rl]",
            talon.length > 9 ? "text-[13px]" : "text-[17px]"
          )}
        >
          {talon}
        </span>
      </span>
    </span>
  );
}
