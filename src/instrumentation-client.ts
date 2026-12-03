import { esPanelInterno } from "@/lib/panelInterno";

// Este archivo corre en TODAS las páginas, el panel interno incluido, así que
// no importa @/lib/analitica de forma estática: se carga con import() y solo
// en el sitio público. Con el import estático, posthog-js (~200 kB de JS)
// entraba en el bundle inicial de /admin, donde la analítica está apagada a
// propósito — el mesón la bajaba con señal mala sin usarla nunca.
//
// PostHog arranca solo si el visitante ya aceptó las cookies en una visita
// anterior. Si no ha decidido, el aviso (AvisoCookies) lo inicia cuando
// acepta; si rechazó, no se carga. Ver @/lib/analitica.
if (!esPanelInterno()) {
  import("@/lib/analitica")
    .then(({ analiticaDisponible, iniciarAnalitica, leerConsentimiento }) => {
      if (analiticaDisponible() && leerConsentimiento() === "aceptado") iniciarAnalitica();
    })
    .catch((error) => console.error("No se pudo cargar la analítica", error));
}
