"use client";

import { useEffect, useState } from "react";
import { fmtCLP } from "@/lib/helpers";
import { redirigirAWebpay } from "@/lib/webpayClient";
import type { PreciosPublicos } from "@/components/cliente/types";
import { FormularioCompraTickets } from "@/components/cliente/tiposLavado/FormularioCompraTickets";
import { OpcionCompra } from "./OpcionCompra";

type Producto = "lavado" | "promo_2_lavados" | "promo_5_lavados";

/** Lo que se compra sin patente, en la app: en Comprar con "Abierto" elegido
 * arriba y en Tickets y Descuentos de quien aún no tiene packs. 1 lavado o las
 * promos de 2 y 4 al mismo precio que para una patente (ver
 * PRODUCTOS_ABIERTOS), y el Pack de Tickets ABIERTOS de la web
 * (TarjetaEmpresa). Todo queda en Mis tickets, para usarlo en cualquier auto o
 * regalarlo / asignarlo a otra persona. */
export function ComprarAbierto() {
  const [precios, setPrecios] = useState<PreciosPublicos | null>(null);
  const [error, setError] = useState(false);
  const [abierta, setAbierta] = useState(false);
  const [pagando, setPagando] = useState<Producto | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/pagos/precios")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setPrecios)
      .catch(() => setError(true));
  }, []);

  async function comprar(producto: Producto) {
    setErr("");
    setPagando(producto);
    try {
      const res = await fetch("/api/pagos/webpay/crear-empresa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ producto, tipoDocumento: "Boleta" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo iniciar el pago");
        setPagando(null);
        return;
      }
      redirigirAWebpay(data.url, data.token);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
      setPagando(null);
    }
  }

  if (error) return <p className="hint">No pudimos cargar los precios. Cambia de pestaña e intenta de nuevo.</p>;
  if (!precios?.tickets) return null;
  const { tickets, lavadoUnico, promo2Lavados, promo5Lavados } = precios;

  // Una promo en $0 está apagada en Configuración: no se ofrece.
  const opciones: { id: Producto; numero: number; titulo: string; precio: number; dias: number }[] = [
    { id: "lavado", numero: 1, titulo: "1 lavado Full Túnel", precio: lavadoUnico.precio, dias: 30 },
    { id: "promo_2_lavados", numero: promo2Lavados.lavados, titulo: `${promo2Lavados.lavados} lavados Full Túnel`, precio: promo2Lavados.precio, dias: promo2Lavados.vigenciaDias },
    { id: "promo_5_lavados", numero: promo5Lavados.lavados, titulo: `${promo5Lavados.lavados} lavados Full Túnel`, precio: promo5Lavados.precio, dias: promo5Lavados.vigenciaDias },
  ];

  return (
    <div className="app-oferta">
      {opciones
        .filter((o) => o.precio > 0)
        .map((o) => (
          <OpcionCompra
            key={o.id}
            numero={o.numero}
            titulo={pagando === o.id ? "Redirigiendo..." : o.titulo}
            sub={`Para cualquier auto · válido ${o.dias} días`}
            precio={fmtCLP(o.precio)}
            onClick={() => comprar(o.id)}
            disabled={pagando !== null}
          />
        ))}
      <OpcionCompra
        plan
        numero={`${tickets.cantidadMinima}+`}
        titulo="Tickets abiertos"
        sub={`Para cualquier patente · ${fmtCLP(tickets.precioUnitario)} c/u`}
        precio={fmtCLP(tickets.precioBase)}
        nota={`${tickets.cantidadMinima} tickets`}
        onClick={() => setAbierta((v) => !v)}
        disabled={pagando !== null}
      />
      {abierta && (
        <FormularioCompraTickets
          cantidadMinima={tickets.cantidadMinima}
          cantidadMaxima={tickets.cantidadMaxima}
          precioUnitario={tickets.precioUnitario}
        />
      )}
      <div className="err" role="alert">
        {err}
      </div>
      <div className="hint">
        Quedan en Tickets y Descuentos: úsalos en cualquier auto o regálalos o asígnalos a otra persona. Cada uno es un lavado Full Túnel con
        aspirado autoservicio, válido desde la compra. Los tickets abiertos se compran de {tickets.cantidadMinima} o más y valen{" "}
        {tickets.vigenciaDias} días.
      </div>
    </div>
  );
}
