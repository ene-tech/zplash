// Tablas cubiertas por el log de auditoría (las que mueven dinero o datos de
// clientes). Perfiles/precios/categoriasGasto/config quedan fuera a
// propósito: bajo riesgo/volumen, ver evaluación en supabase/add-auditoria.sql.
export type TablaAuditada = "clientes" | "ingresos" | "ventas" | "empresas" | "cupones" | "movimientos_contables" | "citas" | "suscripciones_oneclick";

// Una entrada del log de auditoría. Es de solo escritura desde la app (no
// se carga a AppData/memoria, se revisa directo en Supabase); se genera y
// envía desde commit() en AppContext.tsx. datosAnteriores/datosNuevos son
// el snapshot completo de la fila en su forma de la app (camelCase), no la
// fila cruda de la base de datos.
export interface AuditoriaEntrada {
  tabla: TablaAuditada;
  registroId: string;
  accion: "insert" | "update" | "delete";
  datosAnteriores: unknown | null;
  datosNuevos: unknown | null;
  usuario: string | null;
}

// Un cambio de nombre, teléfono o correo de una ficha, leído del log (ver
// getCambiosContactoCliente). `usuario` es el perfil que lo hizo.
export interface CambioContactoCliente {
  campo: "nombre" | "telefono" | "email";
  antes: string | null;
  despues: string | null;
  usuario: string | null;
  fecha: string;
}
