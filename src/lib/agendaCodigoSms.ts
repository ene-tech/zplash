import "server-only";
import crypto from "crypto";

// Código por SMS antes de confirmar una hora de la agenda web (18-dic-2026,
// revisión de seguridad): sin él, cualquiera podía agendar a nombre de un
// celular ajeno y hacerle llegar nuestros SMS. Sin tabla: el servidor firma
// (celular, vencimiento, código) y le entrega al navegador el celular y el
// vencimiento firmados, nunca el código. Para confirmar, el navegador devuelve
// ese comprobante con el código que llegó por SMS y acá se vuelve a firmar.
// Adivinar el código lo frena el límite de intentos por celular en la ruta.
//
// Clave derivada de SESSION_SECRET con un rótulo propio: una firma de acá
// nunca sirve como cookie de sesión ni al revés.

export const DURACION_CODIGO_AGENDA_MS = 10 * 60 * 1000;

function clave(): Buffer {
  const secreto = process.env.SESSION_SECRET;
  if (!secreto) throw new Error("Falta SESSION_SECRET en las variables de entorno");
  return crypto.createHmac("sha256", secreto).update("agenda-web:codigo-sms").digest();
}

function firma(payload: string, codigo: string): string {
  return crypto.createHmac("sha256", clave()).update(`${payload}|${codigo}`).digest("base64url");
}

/** Código de 6 dígitos para `telefono` y el comprobante que va al navegador. */
export function emitirCodigoAgenda(telefono: string, ahora = Date.now()): { codigo: string; comprobante: string } {
  const codigo = String(crypto.randomInt(100000, 1000000));
  const payload = Buffer.from(JSON.stringify({ t: telefono, e: ahora + DURACION_CODIGO_AGENDA_MS })).toString("base64url");
  return { codigo, comprobante: `${payload}.${firma(payload, codigo)}` };
}

export type ResultadoCodigoAgenda = "ok" | "vencido" | "incorrecto";

/** ¿`codigo` es el que se mandó a `telefono` con este comprobante, y no venció? */
export function verificarCodigoAgenda(comprobante: string, telefono: string, codigo: string, ahora = Date.now()): ResultadoCodigoAgenda {
  const punto = comprobante.lastIndexOf(".");
  if (punto === -1 || !/^\d{6}$/.test(codigo)) return "incorrecto";
  const payload = comprobante.slice(0, punto);
  let datos: { t?: unknown; e?: unknown } | null;
  try {
    datos = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return "incorrecto";
  }
  if (!datos || typeof datos !== "object") return "incorrecto";
  // El comprobante es de otro celular: el código no puede servir para este.
  if (datos.t !== telefono || typeof datos.e !== "number") return "incorrecto";
  const esperada = Buffer.from(firma(payload, codigo));
  const recibida = Buffer.from(comprobante.slice(punto + 1));
  if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return "incorrecto";
  // El vencimiento se mira después de la firma: así no se le dice "venció" a
  // un código que además era incorrecto.
  return datos.e < ahora ? "vencido" : "ok";
}

export function textoSmsCodigoAgenda(codigo: string): string {
  return `${codigo} es tu código para agendar tu hora en ZPlash. Vence en 10 minutos. Si no lo pediste, ignora este mensaje.`;
}

export const CAMPANA_SMS_CODIGO_AGENDA = "codigo-agenda-web";
