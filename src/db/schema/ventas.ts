import { boolean, index, integer, numeric, pgTable, text } from "drizzle-orm/pg-core";
import { citas } from "./agenda";
import { clientes } from "./clientes";
import { cupones } from "./cupones";
import { timestamptz } from "./shared";

export const ventas = pgTable(
  "ventas",
  {
    id: text("id").primaryKey(),
    clienteId: text("cliente_id").references(() => clientes.id, { onDelete: "cascade" }),
    patente: text("patente").notNull(),
    nombre: text("nombre").notNull(),
    plan: text("plan").notNull().default(""),
    precio: numeric("precio", { mode: "number" }).notNull().default(0),
    tipo: text("tipo").notNull(),
    fecha: timestamptz("fecha").notNull().defaultNow(),
    creadoPor: text("creado_por"),
    // Operador del mesón cuyo QR originó esta venta Oneclick (ver
    // suscripcionesOneclick.operadorQr). creadoPor no sirve: ahí va el canal.
    operadorQr: text("operador_qr"),
    metodoPago: text("metodo_pago"),
    // N° de la orden de compra de una venta con metodoPago "orden_compra":
    // la factura lo escribe a continuación del producto (ver nombreItem).
    ordenCompra: text("orden_compra"),
    voucher: text("voucher"),
    horaEntrega: text("hora_entrega"),
    fechaEntrega: text("fecha_entrega"),
    citaId: text("cita_id").references(() => citas.id, { onDelete: "set null" }),
    cantidadItems: integer("cantidad_items").notNull().default(1),
    notas: text("notas"),
    estadoPago: text("estado_pago"),
    montoCobrado: numeric("monto_cobrado", { mode: "number" }),
    esServicioAdicional: boolean("es_servicio_adicional").notNull().default(false),
    tipoDocumento: text("tipo_documento"),
    razonSocial: text("razon_social"),
    rut: text("rut"),
    direccion: text("direccion"),
    giro: text("giro"),
    // Email de quien compró (hoy solo se llena en Pack Empresa por web, ver
    // pagosWebpayItems.email) — permite mostrarle esta venta en Mi Cuenta
    // buscando por el correo de la sesión.
    email: text("email"),
    viaCupon: boolean("via_cupon").notNull().default(false),
    cuponCodigo: text("cupon_codigo").references(() => cupones.codigo, { onDelete: "set null" }),
    facturaEmitida: boolean("factura_emitida").notNull().default(false),
    // Folio SII de la factura emitida por SimpleFactura (varias ventas pueden
    // compartirlo). Null en las marcadas a mano como emitidas.
    facturaFolio: integer("factura_folio"),
    // Folio SII de la nota de crédito que anuló esa factura. 0 = emitiéndose,
    // o se mandó sin respuesta legible: revisarla en SimpleFactura.
    notaCreditoFolio: integer("nota_credito_folio"),
    // Momento en que un "Lavado único (Web)" comprado por adelantado desde
    // /pagar se canjeó físicamente en el túnel (ver registrarIngresoLavadoWeb
    // en @/lib/logic/ingresos) — null mientras siga pendiente de canjear.
    // Evita que el mismo lavado pagado online se pueda canjear dos veces.
    canjeadaEn: timestamptz("canjeada_en"),
    // Anuncio Click-to-WhatsApp al que se le cuenta esta venta: copia de
    // clientes.meta_source_id/meta_ctwa_clid, y solo en la PRIMERA venta del
    // cliente posterior al clic (ver atribuirVentasCtwa en
    // @/lib/atribucion/ctwaGuardar). Una venta anterior al clic no se
    // reescribe nunca. No van en ventaToRow: las escribe solo ese camino, así
    // que re-guardar la venta desde una pantalla no las puede borrar.
    metaSourceId: text("meta_source_id"),
    metaCtwaClid: text("meta_ctwa_clid"),
  },
  (t) => [index("ventas_cliente_id_idx").on(t.clienteId), index("ventas_fecha_idx").on(t.fecha)]
);
