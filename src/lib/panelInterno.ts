/**
 * ¿Esta página es el panel interno (admin.zplash.cl, que por dentro es /admin,
 * y el operador que vive ahí)? Nada de analítica corre acá: ensucia los
 * embudos del sitio público y grabaría datos de clientes en pantalla.
 *
 * Vive en su propio módulo —y no en @/lib/analitica— para que
 * instrumentation-client.ts pueda preguntarlo sin importar nada más: así el
 * código de analítica (y con él posthog-js) se baja solo en el sitio público.
 */
export function esPanelInterno(): boolean {
  return window.location.hostname.startsWith("admin.") || window.location.pathname.startsWith("/admin");
}
