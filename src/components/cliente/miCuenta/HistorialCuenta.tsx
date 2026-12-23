"use client";

import { useState } from "react";
import { fmtCLP, fmtFecha } from "@/lib/helpers";
import type { PasadaCliente } from "@/lib/helpers/ingresos";

export interface Compra {
  fecha: string;
  tipo: string;
  monto: number;
  patente: string;
}

type Vista = "compras" | "pasadas";

// 13:15 y no "01:15 p. m.": en una columna de horas se lee de una mirada.
const hora24 = (iso: string) => new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// Historial de Mi Cuenta: lo que compró y, aparte, cada vez que pasó por el
// túnel (con plan, con ticket o pagando el lavado), para que el cliente con
// plan vea cuándo usó sus lavados.
export function HistorialCuenta({ compras, pasadas }: { compras: Compra[]; pasadas: PasadaCliente[] }) {
  const [vista, setVista] = useState<Vista>("compras");
  return (
    <section className="historial-cuenta">
      <h3>Historial</h3>
      <div className="historial-pestanas" role="group" aria-label="Qué historial ver">
        <button type="button" aria-pressed={vista === "compras"} onClick={() => setVista("compras")}>
          Compras
        </button>
        <button type="button" aria-pressed={vista === "pasadas"} onClick={() => setVista("pasadas")}>
          Pasadas
        </button>
      </div>
      {vista === "compras" ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Detalle</th>
                <th>Patente</th>
                <th>Monto</th>
              </tr>
            </thead>
            <tbody>
              {compras.map((c, i) => (
                <tr key={i}>
                  <td className="historial-fecha">{fmtFecha(c.fecha)}</td>
                  <td>{c.tipo}</td>
                  <td>{c.patente || "—"}</td>
                  <td>{fmtCLP(c.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : pasadas.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Patente</th>
                <th>Cómo</th>
              </tr>
            </thead>
            <tbody>
              {pasadas.map((p, i) => (
                <tr key={i}>
                  <td className="historial-fecha">
                    {fmtFecha(p.fecha)}
                    <span>{hora24(p.fecha)}</span>
                  </td>
                  <td>{p.patente}</td>
                  <td>
                    {p.como}
                    {p.ticket && <span className="historial-ticket">{p.ticket}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="card historial-vacio">Todavía no tienes pasadas por el túnel.</p>
      )}
    </section>
  );
}
