import type { OrigenCliente } from "@/types/clientes";

/** Estados de `suscripciones_oneclick` en que la patente tiene una tarjeta de
 * verdad guardada: "activa" cobra sola, "suspendida" sigue inscrita en
 * Transbank aunque el cron la saltee, y "pausada_validacion_x5" es una activa
 * que el cron dejó esperando a que el cliente acepte el X5 (ver
 * cobrarSuscripcion): la tarjeta está, solo falta el sí. Los "pendiente*" son
 * inscripciones a medio camino y "cancelada" ya no existe del lado de
 * Transbank. La lista se exporta para los `inArray` de las consultas; la
 * función es lo mismo sobre una fila ya leída. */
export const ESTADOS_TARJETA_VIVA = ["activa", "suspendida", "pausada_validacion_x5"];

export function tieneTarjetaViva(estado: string | null | undefined): boolean {
  return !!estado && ESTADOS_TARJETA_VIVA.includes(estado);
}

/**
 * La fila ya tiene una tarjeta que cobra, así que una inscripción nueva encima
 * NO puede bajarle el estado a "pendiente": el callback de Transbank puede no
 * llegar nunca (el cliente cierra la pestaña) y la fila quedaría a medio camino
 * para siempre —invisible en Mi Cuenta y saltada por el cron—, o sea la
 * renovación automática se apaga sola. La tarjeta vieja sigue inscrita en
 * Transbank hasta que llegue un tbkUser nuevo: no se da de baja nada al
 * empezar una inscripción (ver cancelarSuscripcionOneclick, el único lugar que
 * llama al delete).
 *
 * Lo usan /api/pagos/oneclick/inscribir (para no pisar el estado) y su
 * /inscripcion/retorno (para dejarlo como estaba si la inscripción falla).
 */
export function conservaTarjetaAlReinscribir(fila: { estado: string; tbkUser?: string | null } | null | undefined): boolean {
  return !!fila?.tbkUser && tieneTarjetaViva(fila.estado);
}

/** Marca pegada al token de inscripción cuando la re-inscripción viene de "Mis
 * tarjetas" (solo guardar, sin cobrar) sobre una fila cuyo estado se conserva:
 * ese bit viajaba en el estado "pendiente_solo_tarjeta" y ahí ya no cabe. Los
 * tokens de Transbank son alfanuméricos, así que el "#" no choca con uno. */
export const MARCA_SOLO_TARJETA = "#solo";

/** Lo que queda en tokenInscripcion cuando Transbank devuelve la inscripción
 * sin tarjeta: qué quería el cliente. El estado no alcanza ("cancelada" es lo
 * mismo que una baja y que una tarjeta guardada que falló, y la "suspendida" se
 * conserva). Lo lee el aviso del mesón (ver planAMedias); la siguiente
 * inscripción o baja lo pisa. Los tokens de Transbank son alfanuméricos, así
 * que el ":" no choca con uno. */
export const INSCRIPCION_FALLIDA = { plan: "fallida:plan", soloTarjeta: "fallida:tarjeta" } as const;

/** true si lo guardado en tokenInscripcion es la marca de arriba y no un token. */
export function esMarcaInscripcionFallida(token: string | null | undefined): boolean {
  return token === INSCRIPCION_FALLIDA.plan || token === INSCRIPCION_FALLIDA.soloTarjeta;
}

/** true si esta inscripción en vuelo solo guarda la tarjeta y no debe cobrar al
 * volver de Transbank — venga el bit por el estado (inscripción de una fila sin
 * tarjeta) o por la marca del token (re-inscripción sobre una que ya cobra). */
export function esInscripcionSoloTarjeta(estado: string, tokenInscripcion: string | null | undefined): boolean {
  return estado === "pendiente_solo_tarjeta" || !!tokenInscripcion?.endsWith(MARCA_SOLO_TARJETA);
}

/**
 * Autos a los que "Usar en mis otros autos" le va a copiar la tarjeta de
 * `origen` (ver compartirTarjetaOneclick): los de la cuenta que no son el
 * origen y que todavía no tienen tarjeta propia viva.
 *
 * Nunca pisa una tarjeta existente a propósito: cambiarle el medio de pago a
 * un auto que ya tiene el suyo es inscribir de nuevo, no heredar el de otro.
 * Lo usan el servidor y la UI (para no ofrecer el botón cuando no hay a quién
 * copiarla), así que la regla vive una sola vez.
 */
export function patentesQueRecibenTarjeta(origen: string, misPatentes: string[], conTarjetaViva: string[]): string[] {
  return misPatentes.filter((p) => p !== origen && !conTarjetaViva.includes(p));
}

export interface EstadoRenovacion {
  label: string;
  /** Variante de .status-pill; "" = etiqueta neutra sin fondo (no hay .info). */
  cls: "ok" | "warn" | "bad" | "";
}

/**
 * Estado de la renovación automática de un cliente, para la columna
 * "Suscripción" de la base de clientes. `estadoOneclick` es el estado de su
 * fila viva en suscripciones_oneclick (la primera del listado ya ordenado por
 * activa < suspendida < pendiente < cancelada), o undefined si nunca inscribió
 * tarjeta.
 *
 * Quién canceló no se guarda en ninguna columna, y solo un estado lo delata:
 * "suspendida" la produce únicamente el admin (anularSuscripcion desde la
 * ficha y "Suspender" en Admin → Suscripciones). "cancelada" es la baja de
 * tarjeta en Transbank, que sale tanto de Mi Cuenta ("Eliminar plan" /
 * "Eliminar tarjeta") como del botón "Cancelar" de Admin → Suscripciones — por
 * eso queda como "Cancelada" a secas y no "Cancelada por cliente": rotularla
 * de una de las dos formas sería inventar el dato.
 *
 * WooCommerce solo aporta el caso positivo: renovacionAutoWooDesde ≠ null es
 * evidencia de que la suscripción vieja sigue viva (el webhook lo limpia al
 * cancelarse), y va rotulado aparte como "RA WOO" porque ese cobro lo hace el
 * sistema viejo y no se puede tocar desde acá. Gana sobre una fila Oneclick
 * suspendida o cancelada —la que sigue cobrando es la de Woo— pero no sobre
 * una activa. suscripcionCanceladaEn NO se usa para el lado negativo porque
 * ese webhook mezcla "cancelled" con "expired": un plan que simplemente venció
 * quedaría rotulado como cancelado por el cliente.
 */
export function estadoRenovacion(
  // META_WHATSAPP (llegó por un anuncio de WhatsApp) cae del lado de "Local":
  // no tiene renovación automática web, igual que cualquier cliente del mesón.
  c: { origen?: OrigenCliente; renovacionAutoWooDesde?: string | null },
  estadoOneclick?: string
): EstadoRenovacion {
  if (estadoOneclick === "activa") return { label: "Renovación automática", cls: "ok" };
  // Tarjeta guardada al comprar tickets (ver estadoParaAdmin): no renueva.
  if (estadoOneclick === "solo_compras" && !c.renovacionAutoWooDesde) return { label: "Tarjeta solo compras", cls: "" };
  if (c.renovacionAutoWooDesde) return { label: "RA WOO", cls: "ok" };
  if (estadoOneclick === "suspendida") return { label: "Cancelada desde admin", cls: "warn" };
  if (estadoOneclick === "cancelada") return { label: "Cancelada", cls: "bad" };
  return { label: `${(c.origen || "LOCAL") === "WEB" ? "Web" : "Local"} sin RA`, cls: "" };
}
