import { detenerPixelMeta, iniciarPixelMeta } from "@/lib/metaPixel";
import { esPanelInterno } from "@/lib/panelInterno";

// Analítica de producto (PostHog: embudos, grabaciones de sesión, mapas de
// calor) solo para el sitio público, y solo después de que el visitante la
// acepta en el aviso de cookies (AvisoCookies). Hasta entonces PostHog ni
// siquiera se inicializa: no hay requests ni cookies/localStorage de PostHog,
// ni la primera visita. Se eligió no inicializar en vez de
// opt_out_capturing_by_default porque así no queda ninguna duda de que nada
// sale antes de aceptar (el init igual pide la configuración remota).
//
// Este módulo NO importa posthog-js: la librería vive en @/lib/posthogCliente
// y se baja con import() dinámico recién al aceptar, para que no entre en el
// bundle inicial del panel interno (ver el comentario de ese archivo).
//
// La clave existe únicamente en el ambiente Production de Vercel: en local,
// en dev:pruebas y en previews no se carga nada y no se mezclan visitas de
// prueba con las reales (y tampoco se muestra el aviso: no hay qué aceptar).
//
// El panel interno (admin.zplash.cl, que por dentro es /admin, y el operador
// que vive ahí) queda fuera: ensucia los embudos y grabaría datos de
// clientes en pantalla.

const KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;

/** localStorage: "aceptado" | "rechazado". Sin valor = todavía no decide. */
export const CLAVE_CONSENTIMIENTO = "zplash_cookies";
/** Evento para que el link "Preferencias de cookies" vuelva a abrir el aviso. */
export const EVENTO_PREFERENCIAS_COOKIES = "zplash:preferencias-cookies";
/** Lo dispara el aviso cuando la persona acepta o rechaza, sin recargar. */
export const EVENTO_CONSENTIMIENTO = "zplash:consentimiento-cookies";

export type Consentimiento = "aceptado" | "rechazado";

export { esPanelInterno };

// Para que el dueño mire la web sin contarse como cliente: entrar una vez a
// zplash.cl/?no_medir=1 marca ese navegador para siempre (?no_medir=0 lo
// desmarca). Ese navegador tampoco ve el aviso de cookies.
export function navegadorExcluido(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get("no_medir");
    if (param === "1") localStorage.setItem("zplash_no_medir", "1");
    if (param === "0") localStorage.removeItem("zplash_no_medir");
    return localStorage.getItem("zplash_no_medir") === "1";
  } catch {
    return false;
  }
}

/** Hay analítica que pedir permiso para usar en esta página y navegador. */
export function analiticaDisponible(): boolean {
  return !!KEY && !esPanelInterno() && !navegadorExcluido();
}

export function leerConsentimiento(): Consentimiento | null {
  try {
    const v = localStorage.getItem(CLAVE_CONSENTIMIENTO);
    return v === "aceptado" || v === "rechazado" ? v : null;
  } catch {
    return null;
  }
}

/** Guarda la decisión y prende o apaga PostHog en el momento, sin recargar. */
export function guardarConsentimiento(valor: Consentimiento): void {
  try {
    localStorage.setItem(CLAVE_CONSENTIMIENTO, valor);
  } catch {
    // Storage bloqueado: la decisión vale solo para esta visita.
  }
  if (valor === "aceptado") iniciarAnalitica();
  else detenerAnalitica();
}

/** Inicializa PostHog (y el pixel de Meta, ver @/lib/metaPixel) si hay
 * analítica disponible. El pixel arranca al tiro; posthog-js se baja aparte,
 * con import() dinámico (ver @/lib/posthogCliente). */
export function iniciarAnalitica(): void {
  if (!KEY || !analiticaDisponible()) return;
  iniciarPixelMeta();
  import("@/lib/posthogCliente")
    .then((m) => m.prenderPosthog(KEY))
    .catch((error) => console.error("No se pudo iniciar PostHog", error));
}

/** Rechazó (o cambió de opinión): deja de capturar y de grabar. */
export function detenerAnalitica(): void {
  detenerPixelMeta();
  // Sin KEY nunca se cargó PostHog: no hay nada que apagar ni para qué bajar
  // la librería.
  if (!KEY) return;
  import("@/lib/posthogCliente")
    .then((m) => m.apagarPosthog())
    .catch((error) => console.error("No se pudo detener PostHog", error));
}
