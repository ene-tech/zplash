import "server-only";

import { getConfig } from "@/lib/dataAccess/config";
import { derivacionesSinRespuesta, marcarRecordatorioDerivacion, registrarDerivacion } from "@/lib/dataAccess/whatsapp/derivaciones";
import { ahoraEnSantiago, dentroDeHorarioOperador } from "@/lib/helpers";
import { enviarPushAGerencia } from "@/lib/push/enviar";

// Chats que el bot le pasó al equipo: el aviso a Gerencia y su insistencia.
// Medido el 20-dic-2026: de 26 chats derivados en 30 días, 19 no tuvieron
// respuesta en WhatsApp — el push salía una vez y si se pasaba, se perdía.

const HORA_MS = 3600_000;
// Horas que se espera desde el aviso anterior antes de cada insistencia.
const ESPERA_HORAS = [1, 3, 12];
// Pasadas 24 h del último mensaje del cliente, Meta ya no deja contestarle con
// texto libre: después de eso insistir no sirve.
const VENTANA_HORAS = 23;

export function tocaRecordar(d: { recordatorios: number; ultimoAvisoEn: string }, ahora: Date): boolean {
  const espera = ESPERA_HORAS[d.recordatorios];
  return espera !== undefined && ahora.getTime() - new Date(d.ultimoAvisoEn).getTime() >= espera * HORA_MS;
}

/** "25 min", "3 horas", "2 días": cuánto lleva esperando el cliente. */
export function haceCuanto(desdeISO: string, ahora: Date): string {
  const min = Math.max(1, Math.round((ahora.getTime() - new Date(desdeISO).getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 48) return horas === 1 ? "1 hora" : `${horas} horas`;
  return `${Math.round(horas / 24)} días`;
}

export async function avisarGerencia(
  quien: string,
  conversacionId: string,
  texto = { title: "Piden hablar con una persona", body: `${quien} escribió por WhatsApp pidiendo hablar con alguien.` }
): Promise<boolean> {
  try {
    // Awaited (no fire-and-forget): en el runtime serverless de Vercel una
    // promesa suelta puede quedar cortada apenas la función responde, así
    // que hay que esperarla antes de seguir aunque no bloquee la
    // conversación si falla (VAPID sin configurar, Gerencia sin
    // suscripción activa, etc. — enviarPushAGerencia no lanza en esos
    // casos, solo devuelve false).
    return await enviarPushAGerencia({
      ...texto,
      // Decía "/", que es la landing pública: tocar la notificación dejaba a
      // Gerencia en la web de clientes, con el panel a varios pasos de
      // distancia. El panel vive en /admin, y el parámetro abre derecho el
      // hilo de quien escribió (lo traduce a la vista AppProvider, ver
      // @/context/AppContext) — hay 24h de ventana de Meta para contestar
      // gratis, así que cada clic de más cuenta.
      url: `/admin?conversacion=${conversacionId}`,
    });
  } catch (error) {
    console.error("Error avisando a Gerencia por push", error);
    return false;
  }
}

/** Avisa a Gerencia y deja el chat anotado como pendiente, para insistir si
 * nadie contesta. Si la tabla falta (SQL sin pegar), el aviso sale igual. */
export async function derivarAlEquipo(quien: string, conversacionId: string, motivo: string, texto?: { title: string; body: string }): Promise<void> {
  await registrarDerivacion(conversacionId, motivo).catch((e) => console.error("No se pudo anotar la derivación de WhatsApp", e));
  await avisarGerencia(quien, conversacionId, texto);
}

/** Cron de 15 min (/api/whatsapp/reglas/programados): le insiste a Gerencia
 * por los chats derivados que nadie ha contestado. Solo en horario de
 * funcionamiento: de noche no hay quien conteste y el aviso se pierde. */
export async function recordarDerivacionesPendientes(): Promise<{ procesados: number; errores: number }> {
  if (!dentroDeHorarioOperador(await getConfig(), ahoraEnSantiago())) return { procesados: 0, errores: 0 };
  const ahora = new Date();
  const desde = new Date(ahora.getTime() - VENTANA_HORAS * HORA_MS).toISOString();
  let procesados = 0;
  let errores = 0;
  for (const d of await derivacionesSinRespuesta(desde, ESPERA_HORAS.length)) {
    if (!tocaRecordar(d, ahora)) continue;
    try {
      const quien = d.nombreContacto || d.telefono;
      const entregado = await avisarGerencia(quien, d.conversacionId, {
        title: `Sin respuesta hace ${haceCuanto(d.creadoEn, ahora)}`,
        body: `${quien}: ${d.motivo}`,
      });
      // No entregado (Gerencia sin dispositivo): no gasta la insistencia.
      if (!entregado) continue;
      await marcarRecordatorioDerivacion(d.id, d.recordatorios + 1);
      procesados++;
    } catch (error) {
      errores++;
      console.error("Error insistiendo por un chat derivado", d.id, error);
    }
  }
  return { procesados, errores };
}
