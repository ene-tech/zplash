import "server-only";
import { asc, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { cupones } from "@/db/schema";
import { esEmailEnviable, fmtCaducidad, fmtCLP } from "@/lib/helpers";
import { envolverHtmlBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";

/** Lo que el correo muestra de cada ticket del pack. */
export interface TicketCorreo {
  codigo: string;
  numeroLote: number;
  totalLote: number;
  valor: number;
  fechaCaducidad: string;
  patentesAutorizadas: string[] | null;
}

export interface CompraTicketsCorreo {
  nombreLote: string;
  total: number;
  tipoDocumento: string;
  razonSocial?: string | null;
  tickets: TicketCorreo[];
}

function escapeHtml(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const TD = "padding:8px 6px; border-bottom:1px solid #e5e2d8; vertical-align:top;";
const TH = "padding:8px 6px; border-bottom:2px solid #262320; text-align:left; font-size:12px; text-transform:uppercase; letter-spacing:0.5px;";

function patentesDe(t: TicketCorreo): string {
  return t.patentesAutorizadas?.length ? t.patentesAutorizadas.map(escapeHtml).join(", ") : "Cualquier patente";
}

/**
 * Correo de confirmación de un Pack de Tickets comprado en la web: resumen de
 * la compra y una fila por ticket con su código, N°, valor, vigencia y para
 * qué patentes sirve. Tabla con estilos inline, igual que envolverHtmlBase:
 * Outlook de escritorio no respeta otro CSS.
 */
export function htmlCompraTickets(c: CompraTicketsCorreo): string {
  const tickets = [...c.tickets].sort((a, b) => a.numeroLote - b.numeroLote);
  const cantidad = tickets.length;
  // Todos los tickets de una compra comparten vigencia y patentes (ver
  // aplicarPagoPackEmpresa); igual se muestran por fila por si no fuera así.
  const vence = tickets[0] ? fmtCaducidad(tickets[0].fechaCaducidad) : "-";
  const conFlota = tickets.some((t) => t.patentesAutorizadas?.length);

  const filas = tickets
    .map(
      (t) => `<tr>
        <td style="${TD} white-space:nowrap;">${t.numeroLote}/${t.totalLote}</td>
        <td style="${TD} font-family:'Courier New', monospace; font-size:16px; font-weight:bold; letter-spacing:2px; white-space:nowrap;">${escapeHtml(t.codigo)}</td>
        <td style="${TD} white-space:nowrap;">${fmtCLP(t.valor)}</td>
        <td style="${TD} white-space:nowrap;">${fmtCaducidad(t.fechaCaducidad)}</td>
        <td style="${TD}">${patentesDe(t)}</td>
      </tr>`
    )
    .join("");

  const comoUsar = conFlota
    ? `Como ingresaste las patentes de tu flota, basta con llegar al local: leemos la patente y pasan, sin código. Si lo prefieren, también pueden dar en caja el código de un ticket disponible.`
    : `Para usar un ticket, el conductor da en caja el código de un ticket disponible. Sirven para cualquier patente.`;

  return envolverHtmlBase(`
    <p style="margin:0 0 16px;">Hola${c.razonSocial ? ` <strong>${escapeHtml(c.razonSocial)}</strong>` : ""}, confirmamos tu compra de <strong>${cantidad} ${cantidad === 1 ? "ticket" : "tickets"}</strong> de lavado. ¡Gracias por preferir Zplash!</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%; margin:0 0 20px; background-color:#f5f5f0; border-radius:6px;">
      <tr><td style="padding:14px 16px; font-size:14px; line-height:1.8;">
        <strong>Lote:</strong> ${escapeHtml(c.nombreLote)}<br>
        <strong>Cantidad:</strong> ${cantidad} ${cantidad === 1 ? "ticket" : "tickets"}<br>
        <strong>Total pagado:</strong> ${fmtCLP(c.total)}<br>
        <strong>Documento:</strong> ${escapeHtml(c.tipoDocumento)}<br>
        <strong>Válidos hasta:</strong> ${vence} (incluido)
      </td></tr>
    </table>
    <p style="margin:0 0 8px; font-weight:bold;">Detalle de tus tickets</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%; margin:0 0 20px; border-collapse:collapse; font-size:13px; color:#262320;">
      <tr>
        <th style="${TH}">N°</th>
        <th style="${TH}">Código</th>
        <th style="${TH}">Valor</th>
        <th style="${TH}">Válido hasta</th>
        <th style="${TH}">Patentes</th>
      </tr>
      ${filas}
    </table>
    <p style="margin:0 0 16px;">${comoUsar} Cada ticket es un lavado y queda marcado como usado con la patente que lo ocupó.</p>
    <p style="margin:0;">Puedes ver en todo momento qué tickets siguen disponibles en &quot;Mis tickets y cupones&quot;, dentro de Mi Cuenta (entrando con este mismo correo).</p>
  `);
}

/**
 * Manda la confirmación con el detalle de los tickets. Relee los cupones de
 * la base en vez de recibirlos: se llama por after() desde
 * aplicarPagoPackEmpresa, que corre dentro de la transacción del retorno de
 * Webpay — si esa transacción se revirtió, no hay cupones y no se manda nada
 * (mismo criterio que emitirFacturasAutomaticas).
 */
export async function enviarCorreoCompraTickets(opts: {
  email: string | null | undefined;
  cuponIds: string[];
  total: number;
  tipoDocumento: string;
  razonSocial?: string | null;
  clienteId?: string | null;
}): Promise<void> {
  const email = (opts.email || "").trim();
  if (!esEmailEnviable(email) || !opts.cuponIds.length) return;

  const filas = await getDb()
    .select({
      codigo: cupones.codigo,
      nombreLote: cupones.nombreLote,
      numeroLote: cupones.numeroLote,
      totalLote: cupones.totalLote,
      valor: cupones.valor,
      fechaCaducidad: cupones.fechaCaducidad,
      patentesAutorizadas: cupones.patentesAutorizadas,
    })
    .from(cupones)
    .where(inArray(cupones.id, opts.cuponIds))
    .orderBy(asc(cupones.numeroLote));
  if (!filas.length) return;

  const cantidad = filas.length;
  const r = await enviarCorreoTransaccional({
    to: email,
    subject: `Confirmación de compra: ${cantidad} ${cantidad === 1 ? "ticket" : "tickets"} de lavado - Zplash`,
    html: htmlCompraTickets({
      nombreLote: filas[0].nombreLote,
      total: opts.total,
      tipoDocumento: opts.tipoDocumento,
      razonSocial: opts.razonSocial,
      tickets: filas,
    }),
    clienteId: opts.clienteId || undefined,
  });
  if (!r.ok) console.error("No se pudo enviar el correo de confirmación del Pack de Tickets", email, r.error);
}
