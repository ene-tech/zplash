// Snapshot opcional de datos de facturación. Lo comparten Cliente y Venta a
// propósito (mismos 5 campos en ambas tablas, ver supabase/schema.sql): al
// registrar una venta con Factura se copian los datos vigentes del cliente
// en ese momento, para no perder el dato histórico si el cliente los cambia
// después. Empresa NO usa este tipo: ahí razonSocial/rut son el registro
// maestro (obligatorios, sin tipoDocumento), no una copia puntual.
export interface DatosFacturacion {
  tipoDocumento?: "Boleta" | "Factura";
  razonSocial?: string;
  rut?: string;
  direccion?: string;
  giro?: string;
}

/**
 * Por dónde ENTRÓ el cliente. "LOCAL" es el mesón, "WEB" las superficies
 * públicas (/pagar, Mi Cuenta, WooCommerce, Instagram) y "META_WHATSAPP"
 * quien llegó escribiendo desde un anuncio Click-to-WhatsApp de Meta.
 *
 * El "enum" vive solo acá: en la base `origen` es text sin check (ver
 * db/schema/clientes.ts), así que agregar un valor no necesita migración.
 *
 * META_WHATSAPP se comporta como LOCAL en TODO lo operativo —no tiene
 * renovación automática web, el mesón le ofrece lo mismo que a un cliente de
 * local (ver estadoRenovacion, useOperadorFoundResult, clienteEnSegmento)—.
 * Se separa únicamente para medir qué trajeron los anuncios: la etiqueta de
 * la tabla de clientes y los filtros de origen de los envíos masivos.
 */
export type OrigenCliente = "WEB" | "LOCAL" | "META_WHATSAPP";

/** Etiqueta de Cliente.origen para pantalla. */
export const ETIQUETA_ORIGEN: Record<OrigenCliente, string> = {
  LOCAL: "Local",
  WEB: "Web",
  META_WHATSAPP: "Meta / WhatsApp",
};

export interface Cliente extends DatosFacturacion {
  id: string;
  nombre: string;
  patente: string;
  telefono?: string;
  email?: string;
  vehiculo?: string;
  // Solo lectura en el dominio: lo escribe el portal cliente directo en la base
  // (ver clientes.alias en el schema), nunca clienteToRow.
  alias?: string;
  plan?: string;
  // Ver ilimitadoHasta en db/schema/clientes.ts — hasta cuándo se le respetan
  // los lavados sin tope del ilimitado viejo a un cliente que ya pagó el X5.
  ilimitadoHasta?: string | null;
  // Ver aceptoX5En en db/schema/clientes.ts — cuándo el cliente del ilimitado
  // viejo aceptó explícitamente pasar al X5. null = todavía no lo acepta y
  // ningún cobro puede migrarlo (ver requiereValidacionX5 en helpers/precios).
  aceptoX5En?: string | null;
  vencimiento?: string | null;
  patentePendiente?: string | null;
  patentePendienteDesde?: string | null;
  fechaContratacion?: string | null;
  // Seteado por el webhook de suscripción de WooCommerce cuando la
  // suscripción del cliente se cancela/vence; lo limpia el webhook de
  // pedidos al recontratar. Uso interno de esos dos endpoints — no hay UI que
  // lo lea o lo edite (ver /api/webhooks/woocommerce/{route,suscripcion}.ts).
  suscripcionCanceladaEn?: string | null;
  // Ver renovacionAutoWooDesde en db/schema/clientes.ts — evidencia de que la
  // renovación mensual de este cliente sigue cobrándola WooCommerce
  // Subscriptions (sistema anterior), usada para mostrárselo en Mi Cuenta.
  renovacionAutoWooDesde?: string | null;
  // Ver precioPlanHeredado en db/schema/clientes.ts — precio de plan que se le
  // respeta a este cliente al renovar antes de vencer, por debajo del vigente.
  precioPlanHeredado?: number | null;
  // Ver sinComunicacionAuto en db/schema/clientes.ts — true deja a este
  // cliente fuera de toda plantilla automática (reglas de WhatsApp y de
  // correo). Se marca desde la ficha del cliente en el Operador.
  sinComunicacionAuto?: boolean;
  // Ver nonGrato en db/schema/clientes.ts — true bloquea ingreso y cobros.
  nonGrato?: boolean;
  // Ver invitacionVipHasta en db/schema/clientes.ts.
  invitacionVipHasta?: string | null;
  origen?: OrigenCliente;
  // Ver meta* en db/schema/clientes.ts — el anuncio Click-to-WhatsApp que
  // trajo a este cliente. metaAtribuidoEn null = sin atribución; una vez
  // escrito no se pisa (primer toque gana, ver @/lib/atribucion/ctwa).
  metaSourceId?: string | null;
  metaCtwaClid?: string | null;
  metaAtribuidoEn?: string | null;
  visitas?: number;
  ultimaVisita?: string;
  ultimaRenovacion?: string;
  creadoEn: string;
  creadoPor?: string;
}

// Patch de un cliente existente: solo los campos que una sesión realmente
// cambió respecto a su propia copia previa (ver patchDeCliente en
// @/lib/helpers/clientes), no la fila completa. upsertClientes (@/lib/serverActions y
// @/lib/dataAccess) escribe en la base únicamente estas columnas — así una
// sesión con una copia desactualizada nunca pisa un campo que no tocó (ver
// memoria del caso HERNAN, 2026-07-27). Un Cliente completo también es un
// ClientePatch válido: es como se representa un alta nueva.
export type ClientePatch = { id: string } & Partial<Omit<Cliente, "id">>;

// Documento adjunto a la ficha (ver @/db/schema/clienteAdjuntos).
export const TIPOS_ADJUNTO_CLIENTE = {
  devolucion: "Comprobante de devolución",
  otro: "Otro",
} as const;
export type TipoAdjuntoCliente = keyof typeof TIPOS_ADJUNTO_CLIENTE;

export interface ClienteAdjunto {
  id: string;
  clienteId: string;
  tipo: TipoAdjuntoCliente;
  detalle?: string;
  nombreArchivo: string;
  tipoMime?: string;
  tamano?: number;
  subidoEn: string;
  subidoPor?: string;
}
