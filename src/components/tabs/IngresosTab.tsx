"use client";

import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { useApp, useHistorialRango } from "@/context/AppContext";
import { TRAMO_LISTA, useListaPorTramos } from "@/hooks/useListaPorTramos";
import { eliminarIngreso } from "@/lib/logic";
import { fmtCLP, fmtFecha, fmtHora, inRange, normPlate, puedeBorrarIngreso, tipoIngreso, ventaLavadoUnicoDeIngreso } from "@/lib/helpers";
import { desgloseVenta, indexarCuponesPorCodigo } from "@/lib/helpers/desgloseVenta";
import type { Ingreso, Venta } from "@/types";
import { IngresoRow } from "./ingresos/IngresoRow";

export default function IngresosTab() {
  const { data, ui, patchUi, commit, loadingHistorial, asegurarHistorialCliente } = useApp();
  const desde = ui.ingresosDesde;
  const hasta = ui.ingresosHasta;
  const search = ui.search || "";
  const puedeBorrar = puedeBorrarIngreso(ui.perfilActual?.nombre, ui.perfilActual?.modulos);
  const [err, setErr] = useState("");

  // Sin filtro de fechas esta tabla lista el historial completo, así que se
  // pide completo; con "Desde" puesto alcanza con esa ventana. El login solo
  // trae los últimos DIAS_HISTORIAL_INICIAL días (ver loadHistorial), y lo que
  // se exporta a Excel es exactamente lo que muestra la tabla.
  const ampliando = useHistorialRango(desde || null);

  const borrarIngreso = useCallback(
    (ingreso: Ingreso) => {
      const ventaPareja = ventaLavadoUnicoDeIngreso(data.ventas, ingreso);
      const avisoVenta = ventaPareja
        ? ` También se elimina la venta de ${ventaPareja.tipo} por ${fmtCLP(ventaPareja.precio)} cobrada junto con este ingreso, para que el cliente no siga apareciendo elegible para el upgrade a Promo 4 lavados.`
        : "";
      patchUi({
        modal: {
          type: "confirm",
          mensaje: `¿Eliminar el ingreso de ${ingreso.nombre} (${ingreso.patente}) del ${fmtFecha(ingreso.fecha)} ${fmtHora(ingreso.fecha)}? Esto también resta la visita que sumó al cliente.${avisoVenta} No se puede deshacer.`,
          confirmLabel: "Eliminar",
          danger: true,
          onConfirm: async () => {
            // eliminarIngreso recalcula `ultimaVisita` del cliente con los
            // ingresos que le queden: si en memoria solo está la ventana
            // reciente, le dejaría una fecha más nueva que la real (o
            // ninguna). Por eso se trae su historial completo antes.
            let completo;
            try {
              completo = await asegurarHistorialCliente(ingreso.clienteId);
            } catch {
              setErr("No se pudo leer el historial del cliente (sin conexión). Intenta de nuevo.");
              return;
            }
            const ok = await commit(eliminarIngreso(completo, ingreso));
            setErr(ok ? "" : "No se pudo eliminar el ingreso (sin conexión). Intenta de nuevo.");
          },
        },
      });
    },
    [data, patchUi, commit, asegurarHistorialCliente]
  );

  // Sin memo, este filtro corría sobre las 4000+ filas de `data.ingresos` en
  // cada tecla del buscador (mismo problema que ClientesTab, ver
  // ./clientes/ClienteRow) — acá además se combina con IngresoRow memoizado
  // para que las filas que siguen calzando con el filtro no se vuelvan a
  // renderizar. Búsqueda diferida y filas por tramos, igual que ClientesTab:
  // en los celulares del mesón las 4000+ filas de una vez trababan la tabla.
  const searchDiferido = useDeferredValue(search);
  const filtered = useMemo(() => {
    const texto = searchDiferido.toLowerCase();
    const patente = normPlate(searchDiferido);
    return data.ingresos
      .filter((i) => !desde || !hasta || inRange(i.fecha, desde, hasta))
      .filter((i) => !texto || i.nombre.toLowerCase().includes(texto) || normPlate(i.patente).includes(patente));
  }, [data.ingresos, desde, hasta, searchDiferido]);
  const { visibles, restantes, mostrarMas } = useListaPorTramos(filtered);

  // Venta cobrada junto con cada ingreso (lavado único / solo túnel / extra
  // plan), para mostrar producto − descuento = pagó. Se indexa por cliente una
  // sola vez: ventaLavadoUnicoDeIngreso recorre todas las ventas y por cada
  // fila sería lento en los celulares del mesón.
  const ventasPorCliente = useMemo(() => {
    const m = new Map<string, Venta[]>();
    for (const v of data.ventas) {
      if (!v.clienteId) continue;
      const arr = m.get(v.clienteId);
      if (arr) arr.push(v);
      else m.set(v.clienteId, [v]);
    }
    return m;
  }, [data.ventas]);
  const ventaDe = useCallback(
    (i: Ingreso) => ventaLavadoUnicoDeIngreso(ventasPorCliente.get(i.clienteId) || [], i),
    [ventasPorCliente]
  );
  const cuponesPorCodigo = useMemo(() => indexarCuponesPorCodigo(data.cupones), [data.cupones]);

  const exportarExcel = () => {
    import("xlsx").then((XLSX) => {
      const filas = filtered.map((i) => {
        const tipo = tipoIngreso(i, { sinPrecio: true });
        const venta = ventaDe(i);
        const d = venta ? desgloseVenta(venta, cuponesPorCodigo) : null;
        return {
          Fecha: fmtFecha(i.fecha),
          Hora: fmtHora(i.fecha),
          Patente: i.patente,
          Cliente: i.nombre,
          Operador: i.creadoPor || "",
          "Tipo de ingreso": tipo.label,
          Producto: venta?.tipo || "",
          Precio: d ? d.precioLista : "",
          Descuento: d ? d.descuento : "",
          "Motivo descuento": d?.motivo || "",
          Pagó: d ? d.total : "",
          "Código descuento": d?.cuponCodigo || "",
          "Estado plan al ingreso": i.planEstadoAlIngreso,
          "Vía cupón": i.viaCupon ? "Sí" : "No",
          "Código cupón": i.cuponCodigo || "",
          Garantía: i.esGarantia ? "Sí" : "No",
          "ID cita": i.citaId || "",
          "ID cliente": i.clienteId,
          "ID ingreso": i.id,
        };
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          filas.length
            ? filas
            : [
                {
                  Fecha: "",
                  Hora: "",
                  Patente: "",
                  Cliente: "",
                  Operador: "",
                  "Tipo de ingreso": "",
                  Producto: "",
                  Precio: "",
                  Descuento: "",
                  "Motivo descuento": "",
                  Pagó: "",
                  "Código descuento": "",
                  "Estado plan al ingreso": "",
                  "Vía cupón": "",
                  "Código cupón": "",
                  Garantía: "",
                  "ID cita": "",
                  "ID cliente": "",
                  "ID ingreso": "",
                },
              ]
        ),
        "Historial de Ingresos"
      );
      XLSX.writeFile(wb, "historial-de-ingresos.xlsx");
    });
  };

  // data.ingresos llega en la oleada "historial" (ver AppContext) — se
  // gatea acá en vez de dejar la tabla vacía un instante. Ver diagnóstico de
  // performance 2026-08-10.
  if (loadingHistorial || ampliando) {
    return <div className="empty">Cargando historial de ingresos…</div>;
  }

  return (
    <div>
      <div className="toolbar">
        <input
          placeholder="Buscar por nombre o patente..."
          value={ui.search || ""}
          onChange={(e) => patchUi({ search: e.target.value })}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={{ fontSize: 11, color: "var(--gray)", textTransform: "uppercase" }}>Desde</label>
          <input
            type="date"
            value={desde || ""}
            style={{ maxWidth: 170 }}
            onChange={(e) => patchUi({ ingresosDesde: e.target.value || null })}
          />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={{ fontSize: 11, color: "var(--gray)", textTransform: "uppercase" }}>Hasta</label>
          <input
            type="date"
            value={hasta || ""}
            style={{ maxWidth: 170 }}
            onChange={(e) => patchUi({ ingresosHasta: e.target.value || null })}
          />
        </div>
        <button
          className="btn ghost"
          style={{ alignSelf: "flex-end" }}
          onClick={() => patchUi({ ingresosDesde: null, ingresosHasta: null })}
        >
          Limpiar fechas
        </button>
        <button className="btn" style={{ alignSelf: "flex-end" }} onClick={exportarExcel}>
          Exportar (Excel)
        </button>
      </div>
      {err && (
        <div className="err" style={{ marginBottom: 10 }}>
          {err}
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Hora</th>
            <th>Patente</th>
            <th>Cliente</th>
            <th>Operador</th>
            <th>Tipo de ingreso</th>
            <th>Producto</th>
            <th>Precio</th>
            <th>Descuento</th>
            <th>Pagó</th>
            {puedeBorrar && <th></th>}
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 ? (
            <tr>
              <td colSpan={puedeBorrar ? 11 : 10}>
                <div className="empty">Sin registros</div>
              </td>
            </tr>
          ) : (
            visibles.map((i) => (
              <IngresoRow
                key={i.id}
                ingreso={i}
                venta={ventaDe(i)}
                cuponesPorCodigo={cuponesPorCodigo}
                puedeBorrar={puedeBorrar}
                onBorrar={borrarIngreso}
              />
            ))
          )}
        </tbody>
      </table>
      {restantes > 0 && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={mostrarMas}>
          Mostrar {Math.min(restantes, TRAMO_LISTA)} más (quedan {restantes.toLocaleString("es-CL")})
        </button>
      )}
    </div>
  );
}
