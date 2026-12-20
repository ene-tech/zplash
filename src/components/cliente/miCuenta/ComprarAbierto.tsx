"use client";

import { useEffect, useState } from "react";
import { fmtCLP } from "@/lib/helpers";
import type { PreciosPublicos } from "@/components/cliente/types";
import { FormularioCompraTickets } from "@/components/cliente/tiposLavado/FormularioCompraTickets";
import { OpcionCompra } from "./OpcionCompra";

/** Comprar de la app con "Abierto" elegido arriba en vez de una patente: los
 * tickets que sirven para cualquier auto. Mismo precio, formulario y pago que
 * el Pack de Tickets ABIERTOS de la web (TarjetaEmpresa). */
export function ComprarAbierto() {
  const [precios, setPrecios] = useState<PreciosPublicos | null>(null);
  const [error, setError] = useState(false);
  const [abierta, setAbierta] = useState(false);

  useEffect(() => {
    fetch("/api/pagos/precios")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setPrecios)
      .catch(() => setError(true));
  }, []);

  if (error) return <p className="hint">No pudimos cargar los precios. Cambia de pestaña e intenta de nuevo.</p>;
  const tickets = precios?.tickets;
  if (!tickets) return null;

  return (
    <div className="app-oferta">
      <OpcionCompra
        plan
        numero={`${tickets.cantidadMinima}+`}
        titulo="Tickets abiertos"
        sub={`Para cualquier patente · ${fmtCLP(tickets.precioUnitario)} c/u`}
        precio={fmtCLP(tickets.precioBase)}
        nota={`${tickets.cantidadMinima} tickets`}
        onClick={() => setAbierta((v) => !v)}
      />
      {abierta && (
        <FormularioCompraTickets
          cantidadMinima={tickets.cantidadMinima}
          cantidadMaxima={tickets.cantidadMaxima}
          precioUnitario={tickets.precioUnitario}
        />
      )}
      <div className="hint">
        Compra {tickets.cantidadMinima} o más. Cada ticket es un lavado Full Túnel, válido {tickets.vigenciaDias} días desde la compra.
      </div>
    </div>
  );
}
