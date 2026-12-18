"use server";

import * as dataAccess from "@/lib/dataAccess";
import { tieneModulo, tieneSesionValida } from "@/lib/session";
import type { AuditoriaEntrada, CambioContactoCliente } from "@/types";

// No es una acción de un tab propio sino el registro interno que hace
// AppContext de las acciones de cualquier perfil; no hay un módulo "auditoria"
// que gatear acá. Intencional, no un descuido.
export async function insertAuditoria(entradas: AuditoriaEntrada[]): Promise<boolean> {
  if (!(await tieneSesionValida())) return false;
  return dataAccess.insertAuditoria(entradas);
}

// Quién cambió el contacto de la ficha: lo ven los mismos perfiles que pueden
// editarlo (el mesón, desde oct-2026, y el módulo Clientes).
export async function obtenerCambiosContactoCliente(clienteId: string): Promise<CambioContactoCliente[]> {
  if (!(await tieneModulo("operador")) && !(await tieneModulo("clientes"))) return [];
  return dataAccess.getCambiosContactoCliente(clienteId);
}
