import { memo } from "react";
import { fmtCLP, fmtFecha, fmtHora, tipoIngreso } from "@/lib/helpers";
import { desgloseVenta } from "@/lib/helpers/desgloseVenta";
import type { Cupon, Ingreso, Venta } from "@/types";

// Fila memoizada por la misma razón que ClienteRow (ver
// @/components/tabs/clientes/ClienteRow): `filtered` cambia de referencia en
// cada tecla del buscador, pero los objetos Ingreso que ya pasaban el filtro
// siguen siendo los mismos — sin memo, React repintaba hasta 4000+ filas por
// cada tecla aunque casi ninguna hubiera cambiado.
export const IngresoRow = memo(function IngresoRow({
  ingreso: i,
  venta,
  cuponesPorCodigo,
  puedeBorrar,
  onBorrar,
}: {
  ingreso: Ingreso;
  // Venta cobrada junto con este ingreso (ver ventaLavadoUnicoDeIngreso); sin
  // venta = entró con plan, ticket o vale y no pagó nada en el momento.
  venta: Venta | undefined;
  cuponesPorCodigo: Map<string, Cupon>;
  puedeBorrar: boolean;
  onBorrar: (i: Ingreso) => void;
}) {
  const tipo = tipoIngreso(i, { sinPrecio: true });
  const d = venta ? desgloseVenta(venta, cuponesPorCodigo) : null;
  return (
    <tr>
      <td>{fmtFecha(i.fecha)}</td>
      <td>{fmtHora(i.fecha)}</td>
      <td className="plate-tag">{i.patente}</td>
      <td>{i.nombre}</td>
      <td>{i.creadoPor || "-"}</td>
      <td>
        <span className={`status-pill ${tipo.cls}`}>{tipo.label}</span>
      </td>
      <td>{venta?.tipo || "-"}</td>
      <td>{d ? fmtCLP(d.precioLista) : "-"}</td>
      <td title={d?.cuponCodigo ? `Código ${d.cuponCodigo}${d.motivo ? ` · ${d.motivo}` : ""}` : undefined}>
        {!d ? (
          "-"
        ) : d.descuento > 0 ? (
          <>
            <div>{`−${fmtCLP(d.descuento)}`}</div>
            {d.motivo && <div style={{ marginTop: 2, fontSize: 11, lineHeight: 1.3, fontWeight: 400, color: "var(--gray)" }}>{d.motivo}</div>}
          </>
        ) : d.cuponSinMonto ? (
          `Cupón ${d.cuponCodigo}`
        ) : (
          "-"
        )}
      </td>
      <td style={{ fontWeight: 600 }}>{d ? fmtCLP(d.total) : "-"}</td>
      {puedeBorrar && (
        <td>
          <button className="icon-btn" onClick={() => onBorrar(i)}>
            Eliminar
          </button>
        </td>
      )}
    </tr>
  );
});
