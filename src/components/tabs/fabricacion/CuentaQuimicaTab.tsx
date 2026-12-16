"use client";

import { useState } from "react";
import { useApp } from "@/context/AppContext";
import { fmtCLP, fmtFecha, ymd } from "@/lib/helpers";
import { conCargoQuimica, resumenCuentaQuimica, totalesConIva } from "@/lib/logic";
import type { MovimientoContable } from "@/types";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import SelectFab from "./SelectFab";
import { fmtCantidad, type FabricacionTabProps } from "./shared";

type FiltroPago = "por_pagar" | "todas";

/** Estado de pago del egreso que creó la recepción (en Contabilidad). */
function estadoPago(
  m: MovimientoContable | undefined,
): "pagado" | "por_pagar" | "sin_egreso" {
  if (!m) return "sin_egreso";
  return m.estado.startsWith("pagado") ? "pagado" : "por_pagar";
}

/** Cuenta con la química (la fábrica): lo que entregó cuando no alcanzó lo
 * nuestro, y lo que se le debe en insumos y maquila. Frascos y envases son
 * nuestros y no entran. Sale de las recepciones, con montos congelados al recibir. */
export default function CuentaQuimicaTab({ datos }: FabricacionTabProps) {
  const { data } = useApp();
  const [proveedorId, setProveedorId] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [filtroPago, setFiltroPago] = useState<FiltroPago>("por_pagar");

  const movPorId = new Map(data.movimientosContables.map((m) => [m.id, m]));
  const proveedorNombre = (id?: string) =>
    data.proveedores.find((p) => p.id === id)?.nombre || "Sin proveedor";
  const deLaFabrica = datos.recepciones.filter(conCargoQuimica);
  const proveedoresUsados = [
    ...new Set(deLaFabrica.map((r) => r.proveedorId ?? "")),
  ];

  const filtradas = deLaFabrica.filter((r) => {
    if (proveedorId && (r.proveedorId ?? "") !== proveedorId) return false;
    const dia = ymd(new Date(r.fecha));
    if (desde && dia < desde) return false;
    if (hasta && dia > hasta) return false;
    // "Por pagar" deja afuera las ya pagadas; una sin egreso (todo salió de lo nuestro) no debe nada.
    if (filtroPago === "por_pagar")
      return (
        estadoPago(
          r.movimientoContableId
            ? movPorId.get(r.movimientoContableId)
            : undefined,
        ) === "por_pagar"
      );
    return true;
  });
  const resumen = resumenCuentaQuimica(filtradas);

  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        Lo que la química puso cuando no alcanzó nuestra materia prima, más la
        maquila. Los frascos, envases e insumos son nuestros y no entran. Montos
        netos congelados al recibir; el pago se marca en Contabilidad (egreso de
        cada recepción).
      </p>

      <div className="toolbar flex-wrap">
        <div className="flex flex-wrap gap-1">
          {(
            [
              { value: "por_pagar", label: "Por pagar" },
              { value: "todas", label: "Todas" },
            ] as const
          ).map((o) => (
            <button
              key={o.value}
              className={`btn ${filtroPago === o.value ? "" : "ghost"}`}
              onClick={() => setFiltroPago(o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
        {proveedoresUsados.length > 1 && (
          <SelectFab
            className="w-56"
            value={proveedorId}
            onChange={setProveedorId}
            placeholder="Todas las fábricas"
            opciones={proveedoresUsados
              .filter(Boolean)
              .map((id) => ({ value: id, label: proveedorNombre(id) }))}
          />
        )}
        <label className="flex items-center gap-1 text-sm">
          Desde{" "}
          <input
            type="date"
            value={desde}
            style={{ maxWidth: 170 }}
            onChange={(e) => setDesde(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-1 text-sm">
          Hasta{" "}
          <input
            type="date"
            value={hasta}
            style={{ maxWidth: 170 }}
            onChange={(e) => setHasta(e.target.value)}
          />
        </label>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="num">{fmtCLP(resumen.totalInsumos)}</div>
          <div className="lbl">Insumos de la química (neto)</div>
        </div>
        <div className="stat-card">
          <div className="num">{fmtCLP(resumen.totalMaquila)}</div>
          <div className="lbl">Maquila (neto)</div>
        </div>
        <div className="stat-card">
          <div className="num">{fmtCLP(resumen.iva)}</div>
          <div className="lbl">IVA 19%</div>
        </div>
        <div
          className={`stat-card ${filtroPago === "por_pagar" && resumen.total > 0 ? "warn" : ""}`}
        >
          <div className="num">{fmtCLP(resumen.total)}</div>
          <div className="lbl">
            {filtroPago === "por_pagar" ? "Total adeudado" : "Total facturado"}{" "}
            · {resumen.recepciones}{" "}
            {resumen.recepciones === 1 ? "recepción" : "recepciones"}
          </div>
        </div>
      </div>

      {resumen.recepciones === 0 ? (
        <div className="empty">
          {filtroPago === "por_pagar"
            ? "No hay nada pendiente de pago a la química"
            : "No hay recepciones en este período"}
        </div>
      ) : (
        <>
          <div>
            <h3 className="mb-2 font-semibold">Lo que entregó la química</h3>
            {resumen.materias.length === 0 && resumen.sinDetalle === 0 ? (
              <div className="empty">
                La química no puso materia prima: alcanzó con lo nuestro
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Materia prima</TableHead>
                    <TableHead className="text-right">
                      Cantidad entregada
                    </TableHead>
                    <TableHead className="text-right">Precio neto</TableHead>
                    <TableHead className="text-right">Monto neto</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {resumen.materias.map((m) => (
                    <TableRow key={m.clave}>
                      <TableCell>{m.nombre}</TableCell>
                      <TableCell className="text-right">
                        {fmtCantidad(m.cantidad)} {m.unidad}
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(m.precioPromedio)} / {m.unidad}
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(m.monto)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {resumen.sinDetalle > 0 && (
                    <TableRow>
                      <TableCell className="text-muted-foreground" colSpan={3}>
                        Sin detalle por materia prima (
                        {resumen.recepcionesSinDetalle}{" "}
                        {resumen.recepcionesSinDetalle === 1
                          ? "recepción anterior"
                          : "recepciones anteriores"}{" "}
                        a este resumen)
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(resumen.sinDetalle)}
                      </TableCell>
                    </TableRow>
                  )}
                  {resumen.redondeo !== 0 && (
                    <TableRow>
                      <TableCell className="text-muted-foreground" colSpan={3}>
                        Redondeo por línea de la factura
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(resumen.redondeo)}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3}>Total insumos</TableCell>
                    <TableCell className="text-right">
                      {fmtCLP(resumen.totalInsumos)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            )}
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Maquila</h3>
            {resumen.productos.length === 0 ? (
              <div className="empty">Sin maquila en estas recepciones</div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Producto</TableHead>
                    <TableHead className="text-right">Unidades</TableHead>
                    <TableHead className="text-right">Maquila neta</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {resumen.productos.map((p) => (
                    <TableRow key={p.nombre}>
                      <TableCell>{p.nombre}</TableCell>
                      <TableCell className="text-right">
                        {fmtCantidad(p.unidades)}
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(p.maquila)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={2}>Total maquila</TableCell>
                    <TableCell className="text-right">
                      {fmtCLP(resumen.totalMaquila)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            )}
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Por recepción</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Fábrica · documento</TableHead>
                  <TableHead className="text-right">Insumos</TableHead>
                  <TableHead className="text-right">Maquila</TableHead>
                  <TableHead className="text-right">Total con IVA</TableHead>
                  <TableHead>Pago</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtradas.map((r) => {
                  const estado = estadoPago(
                    r.movimientoContableId
                      ? movPorId.get(r.movimientoContableId)
                      : undefined,
                  );
                  return (
                    <TableRow key={r.id}>
                      <TableCell>
                        {fmtFecha(r.fecha)}
                        <div className="text-xs text-muted-foreground">
                          {r.propia ? "Fabricación" : "Recepción"}
                        </div>
                      </TableCell>
                      <TableCell>
                        {proveedorNombre(r.proveedorId)}
                        {r.numeroDocumento ? ` · N° ${r.numeroDocumento}` : ""}
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(r.totalMateriasFabrica)}
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(r.totalMaquila)}
                      </TableCell>
                      <TableCell className="text-right">
                        {fmtCLP(
                          totalesConIva(r.totalMaquila, r.totalMateriasFabrica)
                            .total,
                        )}
                      </TableCell>
                      <TableCell>
                        {estado === "pagado" ? (
                          "Pagado"
                        ) : estado === "por_pagar" ? (
                          <strong>Por pagar</strong>
                        ) : (
                          <span className="text-muted-foreground">
                            Sin cobro
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
