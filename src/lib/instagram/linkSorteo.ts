import "server-only";
import { olvidarIntentos, rateLimited } from "@/lib/rateLimit";
import { SORTEO_CIERRE_TEXTO, SORTEO_FECHA_CORTA, SORTEO_PREMIO, sorteoAbierto } from "@/lib/sorteo/config";
import { comentariosRecientes, enviarDmInstagram, responderComentarioPorDm } from "./graph";

// Link del sorteo por Instagram (dic-2026): la publicación pide comentar
// LAVADO y el link llega por mensaje directo. También sirve escribir LAVADO por
// DM. ZPLASH sigue siendo el descuento por seguirnos (ver ./cuponSeguidor).
//
// Los comentarios se leen con un cron (/api/instagram/comentarios) y no por el
// webhook: el webhook está suscrito solo a "messages". Cerradas las
// inscripciones no se contesta nada.

const DIA_MS = 24 * 60 * 60 * 1000;
/** Cuánto hacia atrás mira el cron. Meta deja contestar hasta 7 días después. */
const VENTANA_MS = 6 * DIA_MS;
/** Más que la ventana: a nadie se le contesta dos veces por lo mismo. */
const CONTESTADO_MS = 8 * DIA_MS;
/** Si el envío falla (o la función se corta a la mitad), se reintenta después de esto. */
const REINTENTO_MS = 30 * 60 * 1000;
const MAX_FALLOS = 24;

// Con utm para separar las inscripciones que llegan por este DM de las del
// anuncio (ver sorteo_participantes.utm_source).
export const TEXTO_LINK_SORTEO =
  `¡Hola! Inscríbete gratis en el sorteo de ${SORTEO_PREMIO} aquí: https://zplash.cl/sorteo?utm_source=instagram&utm_medium=dm&utm_campaign=sorteo-comenta-lavado\n\n` +
  `Tienes hasta el ${SORTEO_CIERRE_TEXTO}. Sorteamos el ${SORTEO_FECHA_CORTA}.`;

/** La palabra LAVADO sola, con letras repetidas ("LAVADOOO"), signos, emojis o
 * amigos etiquetados. Una
 * pregunta ("¿cuánto sale el lavado?") la sigue contestando una persona. */
export function pideLinkSorteo(texto: string | null | undefined): boolean {
  const sinEtiquetas = (texto || "").replace(/@[\w.]+/g, " ");
  return /^[^\p{L}\p{N}]*l+a+v+a+d+o+s*[^\p{L}\p{N}]*$/iu.test(sinEtiquetas);
}

/** Contesta un DM que dice LAVADO. */
export async function enviarLinkSorteo(igId: string): Promise<void> {
  if (!sorteoAbierto()) return;
  if (await rateLimited(`instagram-dm:${igId}`, 4, 10 * 60 * 1000)) return;
  await enviarDmInstagram(igId, TEXTO_LINK_SORTEO);
}

/** Una pasada del cron: manda el link a quien comentó LAVADO, una vez por
 * persona aunque comente muchas. */
export async function responderComentariosSorteo(ahora = new Date()): Promise<{ enviados: number; fallidos: number }> {
  const resultado = { enviados: 0, fallidos: 0 };
  if (!sorteoAbierto(ahora)) return resultado;

  const comentarios = await comentariosRecientes(new Date(ahora.getTime() - VENTANA_MS));
  let seguidos = 0;
  for (const { id, autor } of comentarios.filter((c) => pideLinkSorteo(c.texto))) {
    // Se toma antes de enviar, para que dos pasadas a la vez no contesten doble.
    const clave = `instagram-comentario:${autor ?? id}`;
    if (await rateLimited(clave, 1, REINTENTO_MS)) continue;
    const cerrar = async () => {
      await olvidarIntentos(clave);
      await rateLimited(clave, 1, CONTESTADO_MS);
    };
    try {
      await responderComentarioPorDm(id, TEXTO_LINK_SORTEO);
      resultado.enviados++;
      seguidos = 0;
    } catch (error) {
      resultado.fallidos++;
      console.error("No se pudo contestar el comentario de Instagram", id, error);
      // Hay cuentas que no reciben mensajes: tras muchos intentos se deja.
      if (await rateLimited(`instagram-comentario-fallo:${autor ?? id}`, MAX_FALLOS - 1, CONTESTADO_MS)) await cerrar();
      // Varios seguidos es Meta, no la persona: se sigue en la próxima pasada.
      if (++seguidos >= 5) break;
      continue;
    }
    await cerrar();
  }
  return resultado;
}
