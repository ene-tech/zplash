// Atribución de los anuncios Click-to-WhatsApp (CTWA) de Meta: alguien ve un
// anuncio en Facebook/Instagram, aprieta "Enviar mensaje" y el primer mensaje
// que llega al webhook trae un `referral` con el id del anuncio (source_id) y
// el id de ese clic (ctwa_clid).
//
// Hasta ahora ese referral quedaba solo en la conversación
// (conversaciones_whatsapp.anuncio_origen) y se perdía: el cliente nacía con
// origen LOCAL y la venta no sabía de qué anuncio venía. Acá vive la lógica
// PURA de a quién se le copia y cuándo; las escrituras en la base están en
// ./ctwaGuardar (mismo corte que visita.ts vs guardar.ts).
//
// Tres reglas que no se negocian:
//  - Primer toque gana: un cliente ya atribuido no se re-atribuye. Alguien que
//    era cliente y después toca un anuncio no lo "trajo" el anuncio.
//  - WEB no se pisa: a ese cliente lo trajo la web. Se le copia el anuncio
//    para poder medirlo, pero el origen queda WEB.
//  - Una ficha que existía ANTES del clic no cambia de origen: el anuncio no la
//    trajo, la reactivó. Se le copia la marca (así se puede medir la
//    reactivación) y el origen queda como estaba. En noviembre 6 de 17
//    conversaciones enlazadas eran de clientes previos.

import { telefonoE164 } from "@/lib/helpers/validadores";
import type { OrigenCliente, ReferralAnuncioWhatsapp } from "@/types";

/** Cómo se nombra el canal CTWA en atribucion_campana, para que las consultas
 * de campañas lo puedan agrupar junto a lo que ya guarda el flujo web. */
export const CTWA_UTM_SOURCE = "facebook";
export const CTWA_UTM_MEDIUM = "whatsapp_ctwa";
export const CTWA_RUTA = "whatsapp";

const MAX_LARGO = 200;

// Mismo criterio que recortar() en ./visita: sin saltos de línea y acotado,
// porque esto viene de un webhook externo y termina en una columna de texto.
function recortar(valor: string | null | undefined): string | undefined {
  if (!valor || typeof valor !== "string") return undefined;
  const limpio = valor.replace(/[\r\n]/g, "").trim().slice(0, MAX_LARGO);
  return limpio || undefined;
}

export type AtribucionCtwa = {
  sourceId?: string;
  ctwaClid?: string;
  /** fbclid que venga dentro de source_url del anuncio. */
  fbclid?: string;
};

/** fbclid de la URL del anuncio, cuando Meta la manda con uno. Tolera una
 * URL basura o relativa sin lanzar. */
export function fbclidDeSourceUrl(url: string | null | undefined): string | undefined {
  const limpia = recortar(url);
  if (!limpia) return undefined;
  try {
    return recortar(new URL(limpia, "https://zplash.cl").searchParams.get("fbclid"));
  } catch {
    return undefined;
  }
}

/** Lo que vale la pena guardar de un referral. `null` si no trae ni el anuncio
 * ni el clic: sin uno de los dos no hay nada que atribuir. */
export function atribucionDeReferral(referral: ReferralAnuncioWhatsapp | null | undefined): AtribucionCtwa | null {
  if (!referral || typeof referral !== "object") return null;
  const sourceId = recortar(referral.source_id);
  const ctwaClid = recortar(referral.ctwa_clid);
  if (!sourceId && !ctwaClid) return null;
  const fbclid = fbclidDeSourceUrl(referral.source_url);
  return { ...(sourceId ? { sourceId } : {}), ...(ctwaClid ? { ctwaClid } : {}), ...(fbclid ? { fbclid } : {}) };
}

/**
 * Celular normalizado → ficha a la que enganchar su conversación de WhatsApp.
 *
 * Del lado de WhatsApp el número siempre viene en E.164 desde Meta, así que lo
 * que hay que normalizar es el de la ficha (ver telefonoE164). Una persona con
 * dos autos tiene dos fichas con el mismo celular: se queda la primera, para
 * que el enlace no dependa del orden en que lleguen las filas.
 */
export function fichasPorTelefono(pares: { clienteId: string; telefono: string | null | undefined }[]): Map<string, string> {
  const porTelefono = new Map<string, string>();
  for (const p of pares) {
    const telefono = telefonoE164(p.telefono);
    if (telefono && p.clienteId && !porTelefono.has(telefono)) porTelefono.set(telefono, p.clienteId);
  }
  return porTelefono;
}

export type PatchAtribucionCliente = {
  metaSourceId: string | null;
  metaCtwaClid: string | null;
  metaAtribuidoEn: string;
  /** Ausente cuando el origen no cambia: el cliente ya era WEB, o su ficha
   * existía desde antes del clic. */
  origen?: OrigenCliente;
};

/**
 * Qué escribirle a la ficha del cliente cuando su conversación trae un
 * anuncio. `null` = no tocar nada: ya tenía atribución (primer toque gana) o
 * el referral no trae datos útiles.
 *
 * `atribuidoEn` es el momento del clic (anuncio_origen_en de la conversación),
 * no "ahora": es la fecha contra la que después se decide cuál es la primera
 * venta del anuncio — y contra la que se compara `cliente.creadoEn` para saber
 * si el anuncio trajo a este cliente o solo lo hizo volver.
 */
export function patchAtribucionCliente(
  cliente: { origen?: OrigenCliente | null; metaAtribuidoEn?: string | null; creadoEn?: string | null },
  referral: ReferralAnuncioWhatsapp | null | undefined,
  atribuidoEn: string
): PatchAtribucionCliente | null {
  if (cliente.metaAtribuidoEn) return null;
  const a = atribucionDeReferral(referral);
  if (!a) return null;
  // Ficha creada antes del clic: al anuncio se le cuenta la reactivación (la
  // marca y la venta), pero el origen no es suyo. Sin creadoEn (o con una
  // fecha ilegible) se asume que nació del anuncio, como antes.
  const creado = Date.parse(cliente.creadoEn ?? "");
  const clic = Date.parse(atribuidoEn);
  const previa = Number.isFinite(creado) && Number.isFinite(clic) && creado < clic;
  return {
    metaSourceId: a.sourceId ?? null,
    metaCtwaClid: a.ctwaClid ?? null,
    metaAtribuidoEn: atribuidoEn,
    // A un cliente WEB no se le cambia el origen: lo trajo la web y de eso
    // dependen la renovación automática y lo que el mesón le ofrece.
    ...(cliente.origen === "WEB" || previa ? {} : { origen: "META_WHATSAPP" as const }),
  };
}

/**
 * ¿Es ESTA la primera venta que se le cuenta al anuncio? Lo es si es la
 * primera del cliente con fecha igual o posterior al clic.
 *
 * `otrasVentas` son las demás ventas del mismo cliente. Las anteriores al clic
 * no cuentan: si el cliente ya compraba antes de ver el anuncio, esa venta
 * vieja no se reescribe (y la nueva igual se atribuye, que es lo que el
 * anuncio efectivamente trajo de vuelta).
 */
export function esPrimeraVentaAtribuida(
  venta: { id: string; fecha: string },
  atribuidoEn: string | null | undefined,
  otrasVentas: { id: string; fecha: string }[]
): boolean {
  if (!atribuidoEn) return false;
  const clic = Date.parse(atribuidoEn);
  const fecha = Date.parse(venta.fecha);
  if (!Number.isFinite(clic) || !Number.isFinite(fecha) || fecha < clic) return false;
  return !otrasVentas.some((v) => {
    if (v.id === venta.id) return false;
    const otra = Date.parse(v.fecha);
    if (!Number.isFinite(otra) || otra < clic) return false;
    // Empate exacto de fecha (dos ventas del mismo carrito): gana el id menor,
    // para que la elección no dependa del orden en que lleguen las filas.
    return otra < fecha || (otra === fecha && v.id < venta.id);
  });
}

/** Fila de atribucion_campana para la primera venta que trajo un anuncio
 * CTWA. Mismas columnas que escribe el flujo web (ver fila() en ./guardar):
 * así "qué vendió cada campaña" se consulta en un solo lugar. El id es
 * derivado de la venta a propósito — con el insert ON CONFLICT DO NOTHING,
 * eso deja UNA sola fila por venta aunque el camino se repita. */
export function filaAtribucionCtwa(args: {
  ventaId: string;
  referral: ReferralAnuncioWhatsapp | null | undefined;
  /** anuncio_origen_en de la conversación. */
  capturadoEn: string;
}) {
  const a = atribucionDeReferral(args.referral);
  if (!a) return null;
  return {
    id: `ctwa-${args.ventaId}`,
    ventaId: args.ventaId,
    buyOrder: null,
    suscripcionId: null,
    toque: "primera" as const,
    utmSource: CTWA_UTM_SOURCE,
    utmMedium: CTWA_UTM_MEDIUM,
    // El referral trae el anuncio, no la campaña ni el conjunto: el nombre de
    // la campaña se cruza después por este id (ver scripts/meta-ads-campanas.mts).
    utmCampaign: null,
    utmContent: a.sourceId ?? null,
    utmTerm: null,
    fbclid: a.fbclid ?? null,
    ctwaClid: a.ctwaClid ?? null,
    fbc: null,
    fbp: null,
    ruta: CTWA_RUTA,
    capturadoEn: args.capturadoEn,
  };
}
