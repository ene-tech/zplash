"use client";

import { useEffect, useRef } from "react";

// Ticket que se deshace en polvo, vuela hasta el total y se rearma ahí como
// chip, mientras el precio rueda al valor nuevo. Adaptado del componente
// "coupon-dust-checkout" (21st.dev): acá quedó solo la animación, sin el
// checkout de demostración, y las posiciones se miden del DOM al partir en vez
// de venir de una geometría fija. Estilos en globals.css (.promo-cupon-*).

type Tinte = [number, string][];

/** Dorado de marca con brillo. El polvo se tiñe con los mismos tonos. */
const TINTE_DORADO: Tinte = [
  [0, "#ffe08a"],
  [0.3, "#ffc72c"],
  [0.55, "#fff0bf"],
  [0.8, "#ffb81c"],
  [1, "#ffe9a8"],
];

export const FONDO_TICKET =
  "radial-gradient(120% 90% at 28% 18%,rgba(255,255,255,.55),rgba(255,255,255,0) 58%)," +
  `linear-gradient(115deg,${TINTE_DORADO.map(([p, c]) => `${c} ${p * 100}%`).join(",")})`;

/** Línea de tiempo, en segundos desde que parte la animación. */
const T = {
  disolver: 0.13,
  disolverDur: 0.32,
  salida: 0.5,
  salidaDispersion: 0.38,
  viaje: 0.48,
  abrirChip: 0.85,
  precio: 1.45,
  listo: 1.8,
  fin: 2.1,
};

// Tope de partículas: muchos clientes entran desde celulares de gama baja.
const MAX_PARTICULAS = 1800;

/** 0 formulario · 1 polvo en vuelo · 2 se abre el chip · 3 baja el precio · 4 listo */
export type FaseCupon = 0 | 1 | 2 | 3 | 4;

export function sinAnimaciones() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const limitar = (x: number) => Math.min(1, Math.max(0, x));

function suavizar(x: number) {
  x = limitar(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function bezier(a: number, b: number, c: number, d: number, s: number) {
  const m = 1 - s;
  return m * m * m * a + 3 * m * m * s * b + 3 * m * s * s * c + s * s * s * d;
}

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorEn(x: number) {
  const i = Math.max(1, TINTE_DORADO.findIndex(([p]) => x <= p));
  const [p0, c0] = TINTE_DORADO[i - 1];
  const [p1, c1] = TINTE_DORADO[i];
  const a = rgb(c0);
  const b = rgb(c1);
  return a.map((v, j) => v + ((b[j] - v) * (x - p0)) / (p1 - p0));
}

function crearParticula(origen: DOMRect, destino: DOMRect) {
  const r = Math.random;
  const u = r();
  const v = r();
  const chispa = r() < 0.07;
  const blanco = chispa ? 0.85 : 0.15 + r() * 0.5;
  const color = colorEn(u * 0.75 + v * 0.25).map((c) => Math.round(c + (255 - c) * blanco));
  return {
    u,
    v,
    x0: origen.x + u * origen.width,
    y0: origen.y + v * origen.height,
    x1: destino.x + u * destino.width,
    y1: destino.y + v * destino.height,
    suelta: -1,
    sale: T.salida + u * T.salidaDispersion + r() * 0.04,
    dura: T.viaje * (0.95 + r() * 0.1),
    vx: -22 + r() * 42,
    vy: (v - 0.5) * 44 + (r() - 0.6) * 28,
    c1x: (r() - 0.5) * 36,
    c1y: (r() - 0.5) * 36,
    c2x: (r() - 0.5) * 40,
    c2y: (r() - 0.5) * 30,
    lado: (r() - 0.5) * 22,
    lado2: r() * Math.PI * 2,
    tam: chispa ? 2.2 : 1.1 + r() * 0.8,
    color: `rgb(${color.join(",")})`,
  };
}

/**
 * Corre la animación completa y avisa cada cambio de fase. Devuelve la función
 * que la corta (hay que llamarla al desmontar).
 *
 * `tarjeta` es el contenedor posicionado que cubre el `canvas`; `destino` es el
 * chip en su tamaño final, en las coordenadas de la tarjeta.
 */
export function lanzarPolvo(opts: {
  tarjeta: HTMLElement;
  canvas: HTMLCanvasElement;
  ticket: HTMLElement;
  chip: HTMLElement;
  destino: DOMRect;
  onFase: (fase: FaseCupon) => void;
}): () => void {
  const { tarjeta, canvas, ticket, chip, destino, onFase } = opts;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    onFase(4);
    return () => {};
  }

  const ancho = tarjeta.offsetWidth;
  const alto = tarjeta.offsetHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(ancho * dpr);
  canvas.height = Math.round(alto * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = "lighter";

  const marco = tarjeta.getBoundingClientRect();
  const caja = ticket.getBoundingClientRect();
  const origen = new DOMRect(caja.x - marco.x, caja.y - marco.y, caja.width, caja.height);
  const cantidad = Math.min(MAX_PARTICULAS, Math.round((origen.width * origen.height) / 4.4));
  const polvo = Array.from({ length: cantidad }, () => crearParticula(origen, destino));

  // Camino común: sube hacia la derecha, baja por el costado y entra al chip.
  const p1x = ancho * 0.78;
  const p1y = origen.y - 50;
  const p2x = ancho * 0.92;
  const p2y = destino.y - 90;

  // Borde irregular por donde se va deshaciendo el ticket, en px desde su izquierda.
  const borde = (v: number, p: number, t: number) =>
    p * (origen.width + 30) - 15 + 7 * Math.sin(v * 8.5 + t * 17) + 4 * Math.sin(v * 21 - t * 11);

  chip.style.clipPath = "inset(0 100% 0 0)";
  let fase: FaseCupon = 1;
  onFase(1);
  const pasarA = (f: FaseCupon) => {
    if (fase >= f) return;
    fase = f;
    onFase(f);
  };

  const inicio = performance.now();
  let raf = 0;

  const cuadro = (ahora: number) => {
    const t = Math.max(0, (ahora - inicio) / 1000);
    const p = limitar((t - T.disolver) / T.disolverDur);

    if (p >= 1) ticket.style.visibility = "hidden";
    else if (t >= T.disolver) {
      const puntos = Array.from({ length: 13 }, (_, k) => {
        const v = k / 12;
        return `${borde(v, p, t).toFixed(1)}px ${(v * origen.height).toFixed(1)}px`;
      });
      ticket.style.clipPath = `polygon(${puntos.join(",")},101% 100%,101% 0)`;
    }

    ctx.clearRect(0, 0, ancho, alto);
    let llegaron = 0;
    for (const d of polvo) {
      if (d.suelta < 0) {
        if (t < T.disolver || (p < 1 && borde(d.v, p, t) < d.u * origen.width)) continue;
        d.suelta = t;
        d.sale = Math.max(d.sale, t + 0.12);
      }
      const llega = d.sale + d.dura;
      let x = d.x1;
      let y = d.y1;
      let alfa = 1;
      if (t < llega) {
        // Flota cerca del ticket y después toma el camino al chip.
        const g = (1 - Math.exp(-(Math.min(t, d.sale) - d.suelta) * 2.6)) / 2.6;
        const vaiven = Math.sin(t * 5 + d.lado2) * 1.2;
        const bx = d.x0 + d.vx * g + vaiven;
        const by = d.y0 + d.vy * g + vaiven * 0.6;
        if (t < d.sale) {
          x = bx;
          y = by;
          alfa = Math.min(1, (t - d.suelta) * 14);
        } else {
          const s = suavizar((t - d.sale) / d.dura);
          const abre = d.lado * Math.sin(Math.PI * s) * 0.7;
          x = bezier(bx, p1x + d.c1x, p2x + d.c2x, d.x1, s) + abre;
          y = bezier(by, p1y + d.c1y, p2y + d.c2y, d.y1, s) + abre;
        }
      } else {
        llegaron++;
        alfa = 1 - (t - llega) / 0.14;
        if (alfa <= 0) continue;
      }
      ctx.globalAlpha = alfa * (0.62 + 0.38 * Math.sin(t * 19 + d.lado2 * 3));
      ctx.fillStyle = d.color;
      ctx.fillRect(x - d.tam / 2, y - d.tam / 2, d.tam, d.tam);
    }

    // El chip aparece de izquierda a derecha a medida que aterriza su polvo.
    const q = llegaron / cantidad;
    chip.style.clipPath = q >= 1 ? "" : `inset(0 ${((1 - q) * 100).toFixed(1)}% 0 0)`;

    if (t >= T.abrirChip) pasarA(2);
    if (t >= T.precio) pasarA(3);
    if (t >= T.listo) pasarA(4);
    if (t < T.fin || llegaron < cantidad) raf = requestAnimationFrame(cuadro);
    else ctx.clearRect(0, 0, ancho, alto);
  };

  raf = requestAnimationFrame(cuadro);
  return () => cancelAnimationFrame(raf);
}

/** Monto cuyos dígitos giran de izquierda a derecha cada vez que cambia. */
export function MontoRodante({ texto, className }: { texto: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const anterior = useRef("");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const desde = anterior.current;
    anterior.current = texto;
    if (!desde || desde === texto || sinAnimaciones()) {
      el.textContent = texto;
      return;
    }

    const largo = Math.max(desde.length, texto.length);
    const letras = Array.from({ length: largo }, (_, i) => {
      const s = document.createElement("span");
      s.style.display = "inline-block";
      s.textContent = desde[i] ?? "";
      return s;
    });
    el.replaceChildren(...letras);

    const ESCALON = 0.04;
    const GIRO = 0.2;
    const inicio = performance.now();
    let raf = 0;
    const cuadro = (ahora: number) => {
      const t = (ahora - inicio) / 1000;
      letras.forEach((s, i) => {
        const final = texto[i] ?? "";
        const lt = t - i * ESCALON;
        if ((desde[i] ?? "") === final || lt < 0) return;
        const girando = lt < GIRO;
        s.textContent = girando && /[0-9]/.test(final) ? String(Math.floor(Math.random() * 10)) : final;
        s.style.filter = girando ? "blur(2px)" : "";
        s.style.opacity = girando ? "0.65" : "";
      });
      if (t < (largo - 1) * ESCALON + GIRO) raf = requestAnimationFrame(cuadro);
      else el.textContent = texto;
    };
    raf = requestAnimationFrame(cuadro);
    return () => cancelAnimationFrame(raf);
  }, [texto]);

  return <span ref={ref} className={className} />;
}
