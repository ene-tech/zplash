import "server-only";
import crypto from "crypto";

// Códigos para inscribirse en el sorteo (23-dic-2026, decisión del usuario):
// uno de 6 dígitos al correo y otro al celular por SMS, y solo con los dos
// correctos se inscribe. Así el correo y el celular que quedan en la
// participación (y en la ficha nueva) son de quien se inscribe.
//
// Sin tabla, como el código de la agenda (@/lib/agendaCodigoSms): el servidor
// firma los datos de la inscripción (correo, celular, patente y nombre), el
// vencimiento y los dos códigos, y al navegador le entrega los datos y el
// vencimiento firmados, nunca los códigos. Los códigos solo sirven para esos
// mismos datos: no se pueden pedir con una patente y usar con otra.
// Una sola firma cubre los dos códigos: no se puede adivinar uno y después el
// otro. El límite de intentos está en la ruta.
//
// Clave derivada de SESSION_SECRET con un rótulo propio: una firma de acá no
// sirve en otro lado ni al revés.

export const DURACION_CODIGOS_SORTEO_MS = 10 * 60 * 1000;

function clave(): Buffer {
  const secreto = process.env.SESSION_SECRET;
  if (!secreto) throw new Error("Falta SESSION_SECRET en las variables de entorno");
  return crypto.createHmac("sha256", secreto).update("sorteo:codigos-correo-sms").digest();
}

function firma(payload: string, codigoCorreo: string, codigoSms: string): string {
  return crypto.createHmac("sha256", clave()).update(`${payload}|${codigoCorreo}|${codigoSms}`).digest("base64url");
}

function codigoNuevo(): string {
  return String(crypto.randomInt(100000, 1000000));
}

/** Datos de la inscripción ya normalizados (ver normalizarEntradaSorteo). */
export interface DatosCodigosSorteo {
  email: string;
  telefono: string;
  patente: string;
  nombre: string;
}

/** Los dos códigos para estos datos, y el comprobante que va al navegador. */
export function emitirCodigosSorteo(
  d: DatosCodigosSorteo,
  ahora = Date.now()
): { codigoCorreo: string; codigoSms: string; comprobante: string } {
  const codigoCorreo = codigoNuevo();
  const codigoSms = codigoNuevo();
  const datos = { m: d.email, t: d.telefono, p: d.patente, n: d.nombre, e: ahora + DURACION_CODIGOS_SORTEO_MS };
  const payload = Buffer.from(JSON.stringify(datos)).toString("base64url");
  return { codigoCorreo, codigoSms, comprobante: `${payload}.${firma(payload, codigoCorreo, codigoSms)}` };
}

export type ResultadoCodigosSorteo = "ok" | "vencido" | "incorrecto";

/** ¿Son los códigos que se mandaron para estos datos, y no vencieron? */
export function verificarCodigosSorteo(
  comprobante: string,
  d: DatosCodigosSorteo,
  codigoCorreo: string,
  codigoSms: string,
  ahora = Date.now()
): ResultadoCodigosSorteo {
  const punto = comprobante.lastIndexOf(".");
  if (punto === -1 || !/^\d{6}$/.test(codigoCorreo) || !/^\d{6}$/.test(codigoSms)) return "incorrecto";
  const payload = comprobante.slice(0, punto);
  let datos: { m?: unknown; t?: unknown; p?: unknown; n?: unknown; e?: unknown } | null;
  try {
    datos = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return "incorrecto";
  }
  if (!datos || typeof datos !== "object") return "incorrecto";
  // Los códigos se pidieron con otros datos: no sirven para estos.
  if (datos.m !== d.email || datos.t !== d.telefono || datos.p !== d.patente || datos.n !== d.nombre || typeof datos.e !== "number") {
    return "incorrecto";
  }
  const esperada = Buffer.from(firma(payload, codigoCorreo, codigoSms));
  const recibida = Buffer.from(comprobante.slice(punto + 1));
  if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return "incorrecto";
  // El vencimiento se mira después de la firma: así no se le dice "venció" a
  // un código que además era incorrecto.
  return datos.e < ahora ? "vencido" : "ok";
}

export function textoSmsCodigoSorteo(codigo: string): string {
  return `${codigo} es tu código para participar en el sorteo de ZPlash. Vence en 10 minutos. Si no lo pediste, ignora este mensaje.`;
}

export const CAMPANA_SMS_CODIGO_SORTEO = "codigo-sorteo";
