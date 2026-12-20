"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { ADICIONALES_AGENDA_WEB } from "@/lib/agendaWeb";
import { fmtCLP } from "@/lib/helpers";
import { IMAGEN_SERVICIO_GENERICA, obtenerContenidoServicio } from "@/lib/servicioContenido";
import type { PreciosPublicos } from "@/components/cliente/types";
import { Aparece } from "./PiezasApp";

type Servicio = PreciosPublicos["servicios"][number];

/** Lavado de chasis en Comprar de la app (pedido del dueño, 20-dic-2026): lleva
 * a la misma agenda de la web, con la patente elegida en Comprar para no volver
 * a preguntarla. Sin el servicio a la venta no se muestra. */
export function ChasisApp({ patente }: { patente?: string }) {
  const [servicios, setServicios] = useState<Servicio[]>([]);

  useEffect(() => {
    fetch("/api/pagos/precios")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((p: PreciosPublicos) => setServicios(p.servicios.filter((s) => s.id in ADICIONALES_AGENDA_WEB)))
      // Sin precios no hay tarjeta; el resto de la pestaña sigue igual.
      .catch(() => {});
  }, []);

  return servicios.map((s) => {
    const c = obtenerContenidoServicio(s.id);
    // Un tamaño en $0 se cobra al precio base, igual que en la agenda.
    const montos = (s.preciosTamano ? Object.values(s.preciosTamano).map((m) => m || s.precio) : [s.precio]).filter((m) => m > 0);
    return (
      <Aparece key={s.id}>
        <Link
          href={`/servicios/${s.id}${patente ? `?patente=${encodeURIComponent(patente)}` : ""}`}
          className="app-chasis"
          // Al volver de la agenda se cae en Comprar y no en Inicio (ver MiCuentaTab).
          onClick={() => window.history.replaceState(null, "", "/cliente?ver=comprar")}
        >
          <Image src={c.fondo?.ancho ?? c.imagen ?? IMAGEN_SERVICIO_GENERICA} alt="" width={800} height={447} sizes="(min-width: 640px) 600px, 100vw" />
          <span className="app-chasis-texto">
            <strong>{s.nombre}</strong>
            {c.puntos?.map((p) => <small key={p}>{p}</small>)}
            {montos.length > 0 && (
              <span className="app-chasis-precio">
                {s.preciosTamano && "Desde "}
                <b>{fmtCLP(Math.min(...montos))}</b>
                {s.preciosTamano && ", según tu auto"}
              </span>
            )}
            <span className="btn">
              <CalendarDays size={18} aria-hidden /> Agendar Hora
            </span>
            <small>No pagas nada al agendar</small>
          </span>
        </Link>
      </Aparece>
    );
  });
}
