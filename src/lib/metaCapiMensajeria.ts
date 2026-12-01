import "server-only";

import crypto from "crypto";

// Conversions API for Business Messaging: le avisa a Meta que una
// conversación que empezó en un anuncio Click-to-WhatsApp terminó en una
// compra, para que el anuncio pueda optimizar por ventas reales y no solo por
// "conversaciones iniciadas".
//
// Es un endpoint distinto del de @/lib/metaCapi (ese es el del pixel de la
// web, con action_source "website" y sin ningún dato personal). Acá el evento
// NO viene de un navegador: viene del mesón o del cron de cobro, no hay
// cookies ni IP del cliente, y lo que une la compra con el anuncio es el
// ctwa_clid que Meta mandó en el referral del primer mensaje.
//
// Qué se le manda, y por qué hasheado: Meta exige SHA-256 para todo dato que
// identifique a una persona (teléfono, correo, id interno, país). El ctwa_clid
// y el id de la cuenta de WhatsApp van en claro porque son identificadores de
// Meta, no del cliente. Nada de esto sale si falta la configuración de abajo.
//
// Apagado por defecto: sin META_CAPI_DATASET_ID (o sin token) esto es un
// no-op silencioso. Un error acá nunca puede tumbar una venta — el llamador
// (ver atribuirVentasCtwa en @/lib/atribucion/ctwaGuardar) lo corre en
// segundo plano y atrapa todo.

// Fácil de subir cuando Meta deprecie la versión.
const GRAPH_VERSION = "v21.0";
const TIMEOUT_MS = 3000;

export type CompraCtwa = {
  /** ventas.id — va como event_id, que es con lo que Meta deduplica. */
  ventaId: string;
  /** Lo cobrado, en pesos. */
  valor: number;
  /** referral.ctwa_clid del anuncio que trajo la conversación. */
  ctwaClid: string;
  /** Normalizado "+569XXXXXXXX" (ver formatTelefono en @/lib/helpers). */
  telefono?: string | null;
  email?: string | null;
  /** clientes.id — va hasheado como external_id. */
  clienteId?: string | null;
  /** Fecha de la venta en ISO. Sin esto se usa "ahora". */
  fecha?: string | null;
};

function hash(valor: string): string {
  return crypto.createHash("sha256").update(valor, "utf8").digest("hex");
}

/** Teléfono como lo pide Meta: solo dígitos, con código de país y sin "+". */
function telefonoParaMeta(telefono: string): string | undefined {
  const digitos = telefono.replace(/\D/g, "");
  return digitos.length >= 8 ? digitos : undefined;
}

/** Credenciales de la Conversions API de mensajería. `null` = apagado. */
export function configCapiMensajeria(): { dataset: string; token: string } | null {
  const dataset = (process.env.META_CAPI_DATASET_ID || "").trim();
  // El token puede ser el mismo usuario de sistema que ya publica en
  // Instagram y manda los eventos del pixel (META_ADS_TOKEN): necesita
  // permiso sobre el dataset. META_CAPI_TOKEN existe para poder usar uno
  // aparte sin tocar el otro.
  const token = (process.env.META_CAPI_TOKEN || process.env.META_ADS_TOKEN || "").trim();
  if (!dataset || !token) return null;
  return { dataset, token };
}

/**
 * El cuerpo exacto que se le manda a Meta. Separado del envío para poder
 * verlo en un test sin tocar la red.
 *
 * Supuestos sobre la API (documentados en PR_NOTES): action_source
 * "business_messaging" con messaging_channel "whatsapp" a nivel del evento, y
 * ctwa_clid + whatsapp_business_account_id dentro de user_data sin hashear.
 */
export function cuerpoPurchaseCtwa(compra: CompraCtwa, ahoraMs = Date.now()): Record<string, unknown> {
  const userData: Record<string, unknown> = { ctwa_clid: compra.ctwaClid };
  const waba = (process.env.META_WABA_ID || "").trim();
  if (waba) userData.whatsapp_business_account_id = waba;
  const telefono = compra.telefono ? telefonoParaMeta(compra.telefono) : undefined;
  if (telefono) userData.ph = [hash(telefono)];
  const email = compra.email?.trim().toLowerCase();
  if (email) userData.em = [hash(email)];
  if (compra.clienteId) userData.external_id = [hash(compra.clienteId)];
  // Único dato de ubicación que sabemos de verdad: el local está en Temuco.
  userData.country = [hash("cl")];

  const fecha = compra.fecha ? Date.parse(compra.fecha) : NaN;
  const cuerpo: Record<string, unknown> = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor((Number.isFinite(fecha) ? fecha : ahoraMs) / 1000),
        event_id: compra.ventaId,
        action_source: "business_messaging",
        messaging_channel: "whatsapp",
        user_data: userData,
        custom_data: { currency: "CLP", value: compra.valor },
      },
    ],
  };
  // Para verlo en el Administrador de eventos → "Probar eventos" sin ensuciar
  // los datos reales: se pone el código en Vercel y se saca después.
  const test = (process.env.META_CAPI_TEST_EVENT_CODE || "").trim();
  if (test) cuerpo.test_event_code = test;
  return cuerpo;
}

/** Manda el Purchase. No hace nada si falta la configuración; lanza solo si
 * Meta responde con error, para que el llamador lo pueda loguear. */
export async function enviarPurchaseCtwa(compra: CompraCtwa): Promise<boolean> {
  const config = configCapiMensajeria();
  if (!config || !compra.ctwaClid || !(compra.valor > 0)) return false;
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${config.dataset}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.token}` },
    body: JSON.stringify(cuerpoPurchaseCtwa(compra)),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    // Sin datos del cliente en el log: solo el id de la venta y lo que
    // contestó Meta (que no trae PII).
    throw new Error(`Conversions API de mensajería respondió ${res.status} para la venta ${compra.ventaId}: ${(await res.text()).slice(0, 300)}`);
  }
  return true;
}
