// Refleja supabase/schema.sql (documentación del DDL). Desde la adopción de
// drizzle-kit (ver supabase/adopt-drizzle-migrations.sql), los cambios de
// esquema se hacen acá y se generan/aplican con "npm run db:generate" +
// "npm run db:migrate" — ya no a mano en el SQL Editor de Supabase.
//
// Dividido por dominio de negocio, en paralelo a @/lib/dataAccess — el orden
// de los exports respeta las referencias entre tablas (una tabla con FK a
// otra importa esa otra desde su propio módulo; ver por ejemplo ingresos.ts
// importando `citas` de agenda.ts) para que no haya ciclos de import entre
// archivos. `getDb()` (ver @/db) sigue haciendo `import * as schema from
// "./schema"`, así que este barrel debe reexportar cada tabla para que
// drizzle() reciba el mismo objeto de esquema completo que antes.

export * from "./agenda";
export * from "./auditoria";
export * from "./buzon";
export * from "./cierre";
export * from "./clientes";
export * from "./config";
export * from "./contabilidad";
export * from "./cupones";
export * from "./empresas";
export * from "./estanques";
export * from "./ingresos";
export * from "./inventario/destinos";
export * from "./inventario/fabricacion";
export * from "./inventario/insumos";
export * from "./inventario/productos";
export * from "./inventario/proveedores";
export * from "./libro";
export * from "./mail";
export * from "./mailReglas";
export * from "./mantencion";
export * from "./otpCliente";
export * from "./pagos";
export * from "./perfiles";
// Después de ./perfiles: turnos_funcionario y contratos_funcionario tienen FK a perfiles.id.
export * from "./funcionario";
export * from "./precios";
export * from "./pushSubscriptions";
export * from "./servicios";
export * from "./sms";
export * from "./ventas";
export * from "./atribucion";
// Después de ./ventas y ./inventario: venta_items tiene FK a ambas.
export * from "./ventaItems";
export * from "./whatsapp";
export * from "./cajaChica";
// Después de ./contabilidad y ./cajaChica: documentos_compra tiene FK a ambas.
export * from "./documentosCompra";
// Después de ./clientes: cliente_adjuntos tiene FK a clientes.id.
export * from "./clienteAdjuntos";
// Después de ./clientes: cupones_instagram tiene FK a clientes.id.
export * from "./instagram";
// Después de ./clientes: sorteo_participantes tiene FK a clientes.id.
export * from "./sorteo";
// Timbre por QR (llamados de clientes desde el local).
export * from "./timbre";
// Tickets regalados o asignados a un tercero desde Mis tickets.
export * from "./enviosTickets";
