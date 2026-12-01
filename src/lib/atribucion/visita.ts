// Atribución de la visita que termina en una compra.
//
// Primera vs última: se guardan las dos. La última (last-touch) es la campaña
// con la que se cuenta la venta —el aviso o el mensaje que trajo esta visita—
// porque un mismo cliente puede haber entrado antes por otro lado. La primera
// (first-touch) queda para saber qué lo trajo al principio, dentro de la misma
// ventana. Una visita sin utm_* ni fbclid no pisa ninguna de las dos: entrar
// directo a /pagar no borra el anuncio del que vino.
//
// Ventana de 30 días desde que se vio el link. Pasado eso, esa marca ya no se
// le atribuye a una compra.
//
// Consentimiento (ver @/lib/analitica): utm_* y fbclid vienen en el link que
// la persona abrió y se guardan con la compra en nuestra base. No prenden
// PostHog ni el píxel, y no se los mandamos a Meta. _fbp y _fbc son cookies
// del píxel: solo se copian a esta marca si el visitante aceptó las cookies.
// Un navegador con ?no_medir=1 no guarda nada (el dueño no se cuenta).

export const COOKIE_ATRIBUCION = "zp_atrib";
export const VENTANA_ATRIBUCION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_EDAD_COOKIE_S = 30 * 24 * 60 * 60;
const MAX_LARGO = 200;

// ctwa_clid: identificador del clic en un anuncio Click-to-WhatsApp. Llega
// acá cuando ese anuncio manda a la web en vez de abrir el chat (o cuando el
// cliente sigue un link que lo arrastra); para el que entra por WhatsApp el
// mismo dato viene en el referral del webhook, ver @/lib/atribucion/ctwa.
export const CAMPOS_CAMPANA = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "ctwa_clid"] as const;
export type CampoCampana = (typeof CAMPOS_CAMPANA)[number];

export type Toque = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  fbclid?: string;
  ctwa_clid?: string;
  /** Path de la página donde se vio el link (sin query). */
  ruta?: string;
  /** Epoch ms de cuando se vio. */
  en: number;
};

export type AtribucionGuardada = {
  primera?: Toque;
  ultima?: Toque;
  /** Cookie _fbc de Meta. Solo si aceptó las cookies. */
  fbc?: string;
  /** Cookie _fbp de Meta. Solo si aceptó las cookies. */
  fbp?: string;
};

export type ToqueNombre = "primera" | "ultima";

function recortar(valor: string | null | undefined): string | undefined {
  if (!valor) return undefined;
  const limpio = valor.replace(/[\u0000\r\n]/g, "").trim().slice(0, MAX_LARGO);
  return limpio || undefined;
}

/** fb.1.<timestamp>.<id> — lo que escribe el píxel en _fbp y _fbc. */
export function esCookieMeta(valor: string | undefined): valor is string {
  return !!valor && /^fb\.\d\.\d+\.[\w.-]{1,180}$/.test(valor);
}

export function tieneMarca(toque: Partial<Toque> | null | undefined): boolean {
  if (!toque) return false;
  return CAMPOS_CAMPANA.some((campo) => !!toque[campo]);
}

export function toqueDesdeParams(params: URLSearchParams, ruta: string, ahora: number): Toque | null {
  const toque: Toque = { en: ahora };
  for (const campo of CAMPOS_CAMPANA) {
    const valor = recortar(params.get(campo));
    if (valor) toque[campo] = valor;
  }
  if (!tieneMarca(toque)) return null;
  const path = recortar(ruta);
  if (path && path.startsWith("/") && !path.includes("?") && !path.startsWith("//")) toque.ruta = path;
  return toque;
}

export function toqueVigente(toque: Toque | undefined, ahora: number): Toque | undefined {
  if (!toque || typeof toque.en !== "number" || !Number.isFinite(toque.en)) return undefined;
  if (toque.en > ahora + 60_000) return undefined;
  if (ahora - toque.en > VENTANA_ATRIBUCION_MS) return undefined;
  return tieneMarca(toque) ? toque : undefined;
}

function normalizarToque(crudo: unknown, ahora: number): Toque | undefined {
  if (!crudo || typeof crudo !== "object") return undefined;
  const o = crudo as Record<string, unknown>;
  const en = typeof o.en === "number" ? o.en : Number(o.en);
  const toque: Toque = { en };
  for (const campo of CAMPOS_CAMPANA) {
    if (typeof o[campo] === "string") {
      const valor = recortar(o[campo] as string);
      if (valor) toque[campo] = valor;
    }
  }
  if (typeof o.ruta === "string") {
    const ruta = recortar(o.ruta);
    if (ruta && ruta.startsWith("/") && !ruta.includes("?") && !ruta.startsWith("//")) toque.ruta = ruta;
  }
  return toqueVigente(toque, ahora);
}

/** Arma la marca de esta visita. Un link con campaña actualiza la última y,
 * si no había ninguna vigente, también la primera. Sin campaña, no cambia. */
export function incorporarVisita(prev: AtribucionGuardada | null, toque: Toque | null, ahora: number): AtribucionGuardada | null {
  const next: AtribucionGuardada = {};
  const primera = toqueVigente(prev?.primera, ahora);
  const ultima = toqueVigente(prev?.ultima, ahora);
  if (primera) next.primera = { ...primera };
  if (ultima) next.ultima = { ...ultima };
  // Si la primera ya venció y la última sigue en la ventana, esa última pasa
  // a ser la primera: es lo más antiguo que todavía se puede atribuir.
  if (!next.primera && next.ultima) next.primera = { ...next.ultima };
  const vigente = toque ? toqueVigente(toque, ahora) : undefined;
  if (vigente) {
    if (!next.primera) next.primera = { ...vigente };
    next.ultima = { ...vigente };
  }
  if (esCookieMeta(prev?.fbc)) next.fbc = prev.fbc;
  if (esCookieMeta(prev?.fbp)) next.fbp = prev.fbp;
  if (!next.primera && !next.ultima && !next.fbc && !next.fbp) return null;
  return next;
}

/** _fbp/_fbc solo viajan con la compra si ahora mismo el consentimiento está
 * aceptado. Rechazar (o no haber decidido) las saca de la marca. */
export function aplicarConsentimiento(
  prev: AtribucionGuardada | null,
  cookies: { fbc?: string; fbp?: string },
  aceptado: boolean,
  ahora: number
): AtribucionGuardada | null {
  if (!prev) return null;
  const next = incorporarVisita(prev, null, ahora);
  if (!next) return null;
  if (aceptado) {
    if (esCookieMeta(cookies.fbc)) next.fbc = cookies.fbc;
    if (esCookieMeta(cookies.fbp)) next.fbp = cookies.fbp;
  } else {
    delete next.fbc;
    delete next.fbp;
  }
  if (!next.primera && !next.ultima && !next.fbc && !next.fbp) return null;
  return next;
}

export function serializarAtribucion(a: AtribucionGuardada): string {
  return JSON.stringify(a);
}

export function parsearAtribucion(raw: string | null | undefined, ahora: number): AtribucionGuardada | null {
  if (!raw) return null;
  let texto = raw.trim();
  if (!texto.startsWith("{")) {
    try {
      texto = decodeURIComponent(texto);
    } catch {
      return null;
    }
  }
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  const next: AtribucionGuardada = {};
  const primera = normalizarToque(o.primera, ahora);
  const ultima = normalizarToque(o.ultima, ahora);
  if (primera) next.primera = primera;
  if (ultima) next.ultima = ultima;
  if (typeof o.fbc === "string" && esCookieMeta(o.fbc)) next.fbc = o.fbc;
  if (typeof o.fbp === "string" && esCookieMeta(o.fbp)) next.fbp = o.fbp;
  if (!next.primera && !next.ultima && !next.fbc && !next.fbp) return null;
  return next;
}
