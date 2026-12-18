"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { obtenerCambiosContactoCliente } from "@/lib/serverActions";
import { fmtDate, fmtTelefono } from "@/lib/helpers";
import { EVENTO_AUDITORIA_GUARDADA } from "@/context/AppContext";
import type { CambioContactoCliente, Cliente } from "@/types";

const ETIQUETA: Record<CambioContactoCliente["campo"], string> = { nombre: "Nombre", telefono: "Teléfono", email: "Correo" };

function valor(campo: CambioContactoCliente["campo"], v: string | null) {
  if (!v) return "(vacío)";
  return campo === "telefono" ? fmtTelefono(v) : v;
}

// Quién cambió nombre, teléfono o correo de la ficha, leído del log de
// auditoría (ver getCambiosContactoCliente). Se usa en la ficha del admin
// (ClienteInfoModal) y en el mesón (OperadorFoundResult), con `limite` más
// corto ahí para no alargar la tarjeta.
export default function CambiosContactoCliente({ cliente, limite, className = "" }: { cliente: Cliente; limite?: number; className?: string }) {
  // cambios null = el perfil no tiene permiso para leerlos.
  const [cargado, setCargado] = useState<{ id: string; cambios: CambioContactoCliente[] | null } | null>(null);
  const { id, nombre, telefono, email } = cliente;
  // Solo se aplica la respuesta del último pedido: una más vieja que llegue
  // tarde (de esta ficha o de la anterior) no pisa la más nueva.
  const ultimoPedido = useRef(0);

  const cargar = useCallback((clienteId: string) => {
    const pedido = ++ultimoPedido.current;
    obtenerCambiosContactoCliente(clienteId)
      .then((cambios) => {
        if (pedido === ultimoPedido.current) setCargado({ id: clienteId, cambios });
      })
      .catch(() => {});
  }, []);

  // Al abrir la ficha, al pasar a otro cliente o cuando el contacto cambia
  // desde otro lado (portal, otra sesión): se lee de nuevo sin espera.
  useEffect(() => cargar(id), [id, nombre, telefono, email, cargar]);

  // commit() graba la auditoría después de confirmar la ficha y sin esperarla
  // (ver AppContext): cuando avisa que quedó anotado un cambio de esta ficha,
  // se vuelve a leer, así el cambio recién hecho aparece aunque la red tarde.
  useEffect(() => {
    function alGuardar(e: Event) {
      const registros = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(registros) && registros.includes(id)) cargar(id);
    }
    window.addEventListener(EVENTO_AUDITORIA_GUARDADA, alGuardar);
    return () => window.removeEventListener(EVENTO_AUDITORIA_GUARDADA, alGuardar);
  }, [id, cargar]);

  if (!cargado || cargado.id !== id) return null;
  if (cargado.cambios === null) {
    return (
      <div className={`text-xs text-muted-foreground ${className}`}>
        Tu perfil no tiene permiso para ver los cambios de contacto de esta ficha.
      </div>
    );
  }
  const cambios = cargado.cambios.slice(0, limite);
  if (!cambios.length) return null;

  return (
    <div className={`text-xs text-muted-foreground ${className}`}>
      <div className="mb-1 uppercase tracking-wide">Cambios de contacto</div>
      <ul className="space-y-0.5">
        {cambios.map((cm, i) => (
          <li key={`${cm.fecha}-${cm.campo}-${i}`}>
            {ETIQUETA[cm.campo]}: {valor(cm.campo, cm.antes)} → <span className="text-foreground">{valor(cm.campo, cm.despues)}</span>
            {" · "}
            {cm.usuario || "sin perfil"} · {fmtDate(cm.fecha)}
          </li>
        ))}
      </ul>
    </div>
  );
}
