import posthog from "posthog-js";

// El único módulo que importa `posthog-js`, y se carga con import() dinámico
// desde @/lib/analitica. Está separado justamente para eso: antes
// instrumentation-client.ts importaba @/lib/analitica de forma estática, y
// como ese módulo trae posthog-js arriba, la librería entera (~200 kB de JS)
// entraba en el bundle inicial de TODAS las páginas — incluido /admin, donde
// la analítica está apagada a propósito (ver esPanelInterno) y donde el mesón
// la bajaba con señal mala sin usarla nunca.
//
// Ahora posthog-js se baja recién cuando un visitante del sitio público acepta
// las cookies, que es el único momento en que se usa.

/** Arranca PostHog, o levanta el opt-out si ya estaba cargado (había
 * rechazado después de aceptar en esta misma visita). */
export function prenderPosthog(key: string): void {
  if (posthog.__loaded) {
    posthog.opt_in_capturing();
    return;
  }
  posthog.init(key, {
    api_host: "https://eu.i.posthog.com",
    defaults: "2026-08-30",
    person_profiles: "identified_only",
    // Si alguna vez rechazó después de aceptar, PostHog guardó su propio
    // opt-out; ahora que volvió a aceptar hay que levantarlo o no capturaría.
    loaded: (ph) => {
      if (ph.has_opted_out_capturing()) ph.opt_in_capturing();
    },
    session_recording: {
      // Los inputs ya van enmascarados por defecto (patente, correo,
      // teléfono). En Mi Cuenta además se ve el correo/teléfono como texto
      // plano, así que bajo /cliente se enmascara todo el texto.
      maskAllInputs: true,
      maskTextSelector: "*",
      maskTextFn: (text) => (window.location.pathname.startsWith("/cliente") ? text.replace(/\S/g, "*") : text),
    },
  });
}

export function apagarPosthog(): void {
  if (posthog.__loaded) posthog.opt_out_capturing();
}
