"use client";

import { useId } from "react";
import { fmtCLP } from "@/lib/helpers";
import { MARCAS, modelosDe, NO_ESTA, tamanoDeModelo, type VehiculoElegido } from "@/lib/vehiculos";
import { TAMANOS_VEHICULO, TAMANO_DESCRIPCION, type TamanoVehiculo } from "@/types";
import Desplegable from "@/components/ui/desplegable";

// 16 px: con menos, el iPhone hace zoom al abrir el select.
const ESTILO_SELECT = { fontSize: 16 } as const;

/** Marca → modelo → precio, para servicios con precio por tamaño. Si el auto no
 * está en la lista se elige el tipo de vehículo, que da el mismo tamaño. */
export default function SelectorVehiculo({
  valor,
  onChange,
  precios,
}: {
  valor: VehiculoElegido;
  onChange: (v: VehiculoElegido) => void;
  precios: Record<TamanoVehiculo, number>;
}) {
  const id = useId();
  const { marca, modelo, tamano } = valor;
  const conPrecio = TAMANOS_VEHICULO.filter((t) => precios[t] > 0);
  const precio = tamano ? precios[tamano] : 0;

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", columnGap: 12 }}>
        <div className="field">
          <label htmlFor={`${id}-marca`}>Marca</label>
          <Desplegable
            id={`${id}-marca`}
            style={ESTILO_SELECT}
            value={marca}
            onChange={(e) => onChange({ marca: e.target.value, modelo: e.target.value === NO_ESTA ? NO_ESTA : "", tamano: null })}
          >
            <option value="" disabled>
              Elige la marca
            </option>
            {MARCAS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
            <option value={NO_ESTA}>Otra marca</option>
          </Desplegable>
        </div>
        {marca !== NO_ESTA && (
          <div className="field">
            <label htmlFor={`${id}-modelo`}>Modelo</label>
            <Desplegable
              id={`${id}-modelo`}
              style={ESTILO_SELECT}
              value={modelo}
              disabled={!marca}
              onChange={(e) => onChange({ marca, modelo: e.target.value, tamano: tamanoDeModelo(marca, e.target.value) })}
            >
              <option value="" disabled>
                {marca ? "Elige el modelo" : "Primero la marca"}
              </option>
              {modelosDe(marca).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value={NO_ESTA}>Mi modelo no está</option>
            </Desplegable>
          </div>
        )}
        {modelo === NO_ESTA && (
          <div className="field">
            <label htmlFor={`${id}-tipo`}>Tipo de vehículo</label>
            <Desplegable
              id={`${id}-tipo`}
              style={ESTILO_SELECT}
              value={tamano ?? ""}
              onChange={(e) => onChange({ marca, modelo, tamano: e.target.value as TamanoVehiculo })}
            >
              <option value="" disabled>
                Elige el que más se parece
              </option>
              {conPrecio.map((t) => (
                <option key={t} value={t}>
                  {TAMANO_DESCRIPCION[t]}
                </option>
              ))}
            </Desplegable>
          </div>
        )}
      </div>
      <div className="price-row" aria-live="polite" style={{ margin: 0, flexWrap: "wrap", rowGap: 2 }}>
        {precio > 0 ? (
          <>
            <span className="new">{fmtCLP(precio)}</span>
            <span style={{ fontSize: 14 }}>IVA incl.</span>
            <span style={{ flexBasis: "100%", color: "var(--gray)", fontSize: 14 }}>Pagas en el local</span>
          </>
        ) : (
          conPrecio.length > 0 && (
            <span style={{ color: "var(--gray)", fontSize: 14 }}>
              Desde {fmtCLP(Math.min(...conPrecio.map((t) => precios[t])))}. Elige tu auto y te mostramos el precio.
            </span>
          )
        )}
      </div>
    </div>
  );
}
