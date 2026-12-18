"use client";

import { useEffect, useRef, useState } from "react";
import { obtenerCambiosContactoCliente } from "@/lib/serverActions";
import { fmtDate, fmtTelefono } from "@/lib/helpers";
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
  const [cargado, setCargado] = useState<{ id: string; cambios: CambioContactoCliente[] } | null>(null);
  const primeraCarga = useRef(true);
  const { id, nombre, telefono, email } = cliente;

  useEffect(() => {
    let obsoleto = false;
    // commit() graba la auditoría DESPUÉS de confirmar la ficha y sin
    // esperarla (ver AppContext), así que al recién editar se espera un poco
    // para que el cambio propio alcance a aparecer.
    const espera = primeraCarga.current ? 0 : 1500;
    primeraCarga.current = false;
    const t = setTimeout(() => {
      obtenerCambiosContactoCliente(id)
        .then((cambios) => {
          if (!obsoleto) setCargado({ id, cambios });
        })
        .catch(() => {});
    }, espera);
    return () => {
      obsoleto = true;
      clearTimeout(t);
    };
  }, [id, nombre, telefono, email]);

  const cambios = cargado && cargado.id === id ? cargado.cambios.slice(0, limite) : [];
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
