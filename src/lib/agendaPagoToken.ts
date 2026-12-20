import "server-only";
import crypto from "crypto";

// Permiso para pagar online una hora recién agendada (19-dic-2026, pedido del
// dueño). Lo entrega /api/agenda/reservar junto con la reserva y lo exige
// /api/pagos/webpay/crear-cita: así solo paga quien agendó, y el precio y el
// nombre del servicio son los que se le mostraron, no lo que mande el navegador.
//
// Sin tabla, mismo patrón que @/lib/agendaCodigoSms: clave derivada de
// SESSION_SECRET con rótulo propio, para que una firma de acá no sirva en otra parte.

export const DURACION_PAGO_CITA_MS = 2 * 60 * 60 * 1000;

export interface PagoCita {
  citaId: string;
  /** Lo que se cobra, con IVA y con el descuento por pagar online ya aplicado. */
  precio: number;
  servicio: string;
}

function firma(payload: string): string {
  const secreto = process.env.SESSION_SECRET;
  if (!secreto) throw new Error("Falta SESSION_SECRET en las variables de entorno");
  const clave = crypto.createHmac("sha256", secreto).update("agenda-web:pago-cita").digest();
  return crypto.createHmac("sha256", clave).update(payload).digest("base64url");
}

export function emitirPagoCita(pago: PagoCita, ahora = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...pago, e: ahora + DURACION_PAGO_CITA_MS })).toString("base64url");
  return `${payload}.${firma(payload)}`;
}

/** Lo firmado por emitirPagoCita, o null si el token no es nuestro o venció. */
export function leerPagoCita(token: string, ahora = Date.now()): PagoCita | null {
  const punto = token.lastIndexOf(".");
  if (punto === -1) return null;
  const payload = token.slice(0, punto);
  const esperada = Buffer.from(firma(payload));
  const recibida = Buffer.from(token.slice(punto + 1));
  if (esperada.length !== recibida.length || !crypto.timingSafeEqual(esperada, recibida)) return null;
  // Recién acá se lee: lo firmamos nosotros, así que trae la forma de PagoCita.
  const { e, ...pago } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PagoCita & { e: number };
  return e < ahora ? null : pago;
}
