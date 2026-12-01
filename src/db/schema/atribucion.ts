import { index, pgTable, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./shared";

// De qué aviso o mensaje vino la visita que compró. Una fila por toque
// (primera / ultima) y, cuando el pago ya se aplicó, con la venta y el
// buyOrder de Transbank. El cron de renovación no escribe acá.
//
// Sin FK a ventas ni a pagos: el alta es un SQL aparte
// (supabase/atribucion-campana-2026-11-30.sql) y el cobro no puede depender
// de que esa tabla ya exista. Ver @/lib/atribucion.
export const atribucionCampana = pgTable(
  "atribucion_campana",
  {
    id: text("id").primaryKey(),
    ventaId: text("venta_id"),
    // pagos_webpay.buy_order, o cobros_oneclick.id en el primer cobro.
    buyOrder: text("buy_order"),
    // Suscripción Oneclick: el buyOrder del primer cobro recién existe al
    // volver de la inscripción.
    suscripcionId: text("suscripcion_id"),
    // "primera" | "ultima". La venta se cuenta por "ultima".
    toque: text("toque").notNull(),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    fbclid: text("fbclid"),
    // Click-to-WhatsApp: id del clic en el anuncio. Llega por el `referral`
    // del webhook de WhatsApp (ver @/lib/atribucion/ctwa) o por ?ctwa_clid=
    // en un link que abre la web.
    ctwaClid: text("ctwa_clid"),
    // Copias de las cookies del píxel, solo si el visitante aceptó cookies.
    fbc: text("fbc"),
    fbp: text("fbp"),
    ruta: text("ruta"),
    capturadoEn: timestamptz("capturado_en"),
    creadoEn: timestamptz("creado_en").notNull().defaultNow(),
  },
  (t) => [
    index("atribucion_campana_venta_id_idx").on(t.ventaId),
    index("atribucion_campana_buy_order_idx").on(t.buyOrder),
    index("atribucion_campana_suscripcion_id_idx").on(t.suscripcionId),
    index("atribucion_campana_utm_campaign_idx").on(t.utmCampaign),
    index("atribucion_campana_ctwa_clid_idx").on(t.ctwaClid),
  ]
);
