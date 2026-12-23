import { isValidPatente, normPlate, telefonoE164, isValidEmail, esCorreoDeRelleno } from "@/lib/helpers/validadores";

/** Base de los links que van en el correo y el SMS. */
export const URL_ENVIO = "https://zplash.cl/regalo/";
export const MAX_NOMBRE_DESTINATARIO = 60;

export interface DatosDestinatario {
  nombre: string;
  email: string;
  telefono: string;
}

/** Valida y limpia lo que el comprador escribió sobre el destinatario. El
 * teléfono tiene que ser un celular chileno: el aviso sale por SMS. */
export function limpiarDestinatario(
  entrada: { nombre?: unknown; email?: unknown; telefono?: unknown },
  emailComprador: string
): { ok: true; datos: DatosDestinatario } | { ok: false; error: string } {
  const nombre = (typeof entrada.nombre === "string" ? entrada.nombre : "").trim().replace(/\s+/g, " ").slice(0, MAX_NOMBRE_DESTINATARIO);
  const email = (typeof entrada.email === "string" ? entrada.email : "").trim().toLowerCase();
  const telefono = telefonoE164(typeof entrada.telefono === "string" ? entrada.telefono : "");
  if (!nombre) return { ok: false, error: "Escribe el nombre de quien lo recibe" };
  if (!isValidEmail(email) || esCorreoDeRelleno(email)) return { ok: false, error: "Revisa el correo: tiene que ser uno donde reciba mensajes" };
  if (email === emailComprador.trim().toLowerCase()) return { ok: false, error: "Ese es tu propio correo: los tickets ya están en tu cuenta" };
  if (!telefono) return { ok: false, error: "Revisa el celular: tiene que ser un celular chileno" };
  return { ok: true, datos: { nombre, email, telefono } };
}

export function patenteValida(p: unknown): string | null {
  const patente = normPlate(typeof p === "string" ? p : "");
  return isValidPatente(patente) ? patente : null;
}

/** El nombre de quien manda sale de su ficha, que el cliente edita a gusto: en
 * el correo y el SMS de ZPlash va solo con letras, para que nadie cuele un link
 * o un texto engañoso. Vacío = "Un cliente de ZPlash" (ver deParte). */
export function limpiarNombreRemitente(n: string | null | undefined): string {
  return (n || "").normalize("NFC").replace(/[^\p{L}\s'-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

/** "Juan Pérez" → "Juan": en el SMS cada carácter cuenta. */
export const primerNombre = (n: string | null | undefined) => (n || "").trim().split(/\s+/)[0] || "";

const lavados = (n: number) => (n === 1 ? "un lavado" : `${n} lavados`);

function escaparHtml(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface DatosAviso {
  regalo: boolean;
  remitente: string;
  destinatario: string;
  cantidad: number;
  codigos: string[];
  /** "DD-MM-AAAA", ya formateada (fmtCaducidad). */
  vence: string;
  token: string;
}

/** Nombre de quien manda, o algo neutro si la cuenta no tiene nombre. */
const deParte = (remitente: string) => remitente || "Un cliente de ZPlash";

export function asuntoAviso(a: DatosAviso): string {
  return a.regalo
    ? `🎁 ${deParte(a.remitente)} te regaló ${lavados(a.cantidad)} Full Túnel en ZPlash`
    : `Te asignaron ${lavados(a.cantidad)} Full Túnel en ZPlash`;
}

/** Va sin tildes ni emojis: enviarSms lo pasa a GSM-7 igual, así se ve tal cual. */
export function smsAviso(a: DatosAviso): string {
  const quien = primerNombre(a.remitente) || "Un cliente de ZPlash";
  const que = a.cantidad === 1 ? "1 lavado Full Tunel" : `${a.cantidad} lavados Full Tunel`;
  const codigo = a.codigos.length === 1 ? ` Codigo: ${a.codigos[0]}.` : "";
  return (
    `ZPlash: ${quien} te ${a.regalo ? "regalo" : "asigno"} ${que}. ` +
    `Registra tu patente en ${URL_ENVIO.replace("https://", "")}${a.token}${codigo} ` +
    `Valido hasta el ${a.vence} (incluido).`
  );
}

/** Cuerpo del correo (va dentro de envolverHtmlBase). El regalo lleva un
 * ticket de regalo; la asignación es un aviso sobrio, como de flota. Tablas e
 * estilos en línea: es lo único que se ve igual en todos los correos. */
export function htmlAviso(a: DatosAviso): string {
  const quien = escaparHtml(deParte(a.remitente));
  const hola = escaparHtml(primerNombre(a.destinatario));
  const link = `${URL_ENVIO}${a.token}`;
  const que = a.cantidad === 1 ? "1 lavado Full Túnel" : `${a.cantidad} lavados Full Túnel`;
  const codigos = a.codigos.map((c) => `<strong style="letter-spacing:2px;">${escaparHtml(c)}</strong>`).join(" · ");

  const ticket = a.regalo
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; border:2px dashed #262320; border-radius:12px; background-color:#ffc72c;">
        <tr>
          <td width="34%" style="padding:18px 10px; text-align:center; border-right:2px dashed #262320; color:#262320;">
            <div style="font-size:34px; line-height:1;">🎁</div>
            <div style="margin-top:8px; font-size:11px; font-weight:bold; letter-spacing:3px;">REGALO</div>
          </td>
          <td style="padding:18px 16px; color:#262320;">
            <div style="font-size:11px; font-weight:bold; letter-spacing:3px;">ADMITE ${a.cantidad}</div>
            <div style="margin-top:4px; font-size:22px; font-weight:bold; line-height:1.2;">${que}</div>
            <div style="margin-top:4px; font-size:13px;">Con aspirado autoservicio · De parte de ${quien}</div>
            <div style="margin-top:8px; font-size:12px;">Válido hasta el <span style="white-space:nowrap;">${a.vence}</span> (incluido)</div>
          </td>
        </tr>
      </table>`
    : `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px; border:1px solid #e5e2d8; border-radius:8px;">
        <tr>
          <td style="padding:16px 18px; color:#262320;">
            <div style="font-size:20px; font-weight:bold;">${que}</div>
            <div style="margin-top:4px; font-size:13px; color:#8a8780;">${a.cantidad === 1 ? "Asignado" : "Asignados"} por ${quien} · ${a.cantidad === 1 ? "válido" : "válidos"} hasta el <span style="white-space:nowrap;">${a.vence}</span> (incluido)</div>
          </td>
        </tr>
      </table>`;

  const intro = a.regalo
    ? `<p style="margin:0 0 16px;">Hola ${hola}: <strong>${quien}</strong> te regaló ${que} en ZPlash Car Wash, con aspirado autoservicio incluido.</p>`
    : `<p style="margin:0 0 16px;">Hola ${hola}: <strong>${quien}</strong> te asignó ${que} en ZPlash Car Wash, con aspirado autoservicio incluido.</p>`;

  return `
    ${intro}
    ${ticket}
    <p style="margin:0 0 20px;">Registra la patente de tu auto y después solo la dices al llegar al local: no necesitas mostrar nada.</p>
    <p style="margin:0 0 24px; text-align:center;">
      <a href="${link}" style="display:inline-block; background-color:#262320; color:#ffc72c; font-weight:bold; font-size:15px; text-decoration:none; padding:14px 32px; border-radius:6px;">Registrar mi patente</a>
    </p>
    <p style="margin:0 0 8px; font-size:13px; color:#8a8780;">Si prefieres, también puedes decir ${a.codigos.length === 1 ? "este código" : "uno de estos códigos"} al pagar en el local: ${codigos}</p>
    <p style="margin:0; font-size:13px; color:#8a8780;">ZPlash Car Wash · Prieto Norte 71, Temuco.</p>`;
}
