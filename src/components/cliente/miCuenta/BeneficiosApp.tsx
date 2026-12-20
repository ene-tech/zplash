"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import Patente from "@/components/cliente/Patente";
import type { Beneficio } from "@/lib/helpers/beneficiosCuenta";
import { fmtCLP } from "@/lib/helpers";
import { OpcionCompra } from "./OpcionCompra";
import { Aparece } from "./PiezasApp";
import { TicketDescuento } from "./TicketDescuento";

const A_LA_VISTA = 3;

/** Descuentos y promociones que el cliente puede usar hoy, en Inicio de la app
 * (pedido del dueño, 20-dic-2026). Cada uno lleva a donde se usa; sin nada
 * disponible no ocupa espacio. */
export function BeneficiosApp({ beneficios, variosAutos, onIr }: { beneficios: Beneficio[]; variosAutos: boolean; onIr: (b: Beneficio) => void }) {
  const [todos, setTodos] = useState(false);
  if (!beneficios.length) return null;
  return (
    <Aparece>
      <section className="app-beneficios">
        <h3>Tus descuentos y promociones</h3>
        <ul>
          {(todos ? beneficios : beneficios.slice(0, A_LA_VISTA)).map((b) => {
            const contenido = (
              <>
                <b>{b.valor}</b>
                <span>
                  {b.titulo}
                  <small>{b.pie}</small>
                  {variosAutos && b.patente && <Patente patente={b.patente} />}
                </span>
                {b.destino && <ChevronRight size={18} aria-hidden />}
              </>
            );
            return (
              <li key={b.clave}>
                {b.descuento ? (
                  b.destino ? (
                    <button type="button" className="app-ticket-descuento" onClick={() => onIr(b)}>
                      <TicketDescuento valor={b.valor} {...b.descuento} />
                    </button>
                  ) : (
                    <TicketDescuento valor={b.valor} {...b.descuento} />
                  )
                ) : b.suma ? (
                  <OpcionCompra
                    plan
                    numero={b.valor}
                    titulo={b.titulo}
                    sub={
                      <>
                        {b.pie}
                        {variosAutos && b.patente && <Patente patente={b.patente} />}
                      </>
                    }
                    precio={`+${fmtCLP(b.suma)}`}
                    onClick={() => onIr(b)}
                  />
                ) : b.destino ? (
                  <button type="button" className="app-beneficio" onClick={() => onIr(b)}>
                    {contenido}
                  </button>
                ) : (
                  <div className="app-beneficio">{contenido}</div>
                )}
              </li>
            );
          })}
        </ul>
        {beneficios.length > A_LA_VISTA && (
          <button type="button" className="app-pack-mas" aria-expanded={todos} onClick={() => setTodos(!todos)}>
            {todos ? "Ver menos" : `Ver los ${beneficios.length}`}
            <ChevronDown size={16} aria-hidden style={{ transform: todos ? "rotate(180deg)" : undefined }} />
          </button>
        )}
      </section>
    </Aparece>
  );
}
