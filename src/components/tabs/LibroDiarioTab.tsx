"use client";

import { useMemo, useState } from "react";
import { useAppData } from "@/context/AppContext";
import { CANAL_INGRESO_OTROS, categoriaAGrupo, diaCaja, fmtCLP, fmtFecha, fmtHora, GRUPOS_GASTO_EERR, primerDiaMesActualYMD } from "@/lib/helpers";
import type { MovimientoContable } from "@/types";
import Desplegable from "@/components/ui/desplegable";

// Libro Diario: todos los ingresos y egresos de movimientos_contables en una
// sola lista, como una cartola. Es la misma fuente del EERR (las ventas ya
// crean su ingreso solas, ver movimientoContableDesdeVenta), así que lo que
// suma aquí cuadra con ese informe.

type Orden = "fecha" | "creadoEn" | "monto";

const ESTADO_LABEL: Record<string, string> = {
  pagado: "Pagado",
  pendiente: "Pendiente",
  pagado_cc: "Pagado desde CC",
  pagado_efectivo: "Pagado en Efectivo",
  pagado_fondo_rendir: "Pagado con fondo por rendir",
  pagado_caja_chica: "Pagado con caja chica",
  x_rendir: "X Rendir",
  pendiente_pago: "Pendiente de Pago",
};
const ESTADO_OK = new Set(["pagado", "pagado_cc", "pagado_efectivo", "pagado_fondo_rendir", "pagado_caja_chica"]);

// Cuántas filas se pintan de una vez: un mes trae una fila por venta.
const PAGINA = 300;

export default function LibroDiarioTab() {
  const { data } = useAppData();
  const [desde, setDesde] = useState(primerDiaMesActualYMD);
  const [hasta, setHasta] = useState(() => diaCaja(new Date().toISOString()));
  // "todas" | "tipo:ingreso" | "tipo:egreso" | "canal:X" | "grupo:X" | "cat:X"
  const [clasificacion, setClasificacion] = useState("todas");
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState<Orden>("fecha");
  const [asc, setAsc] = useState(true);
  const [visibles, setVisibles] = useState(PAGINA);

  // Clasificación de cada movimiento: canal para ingresos, grupo + categoría
  // del EERR para egresos (mismo criterio de "sin categoría" que EERRTab).
  const clasificar = useMemo(
    () => (m: MovimientoContable) => {
      if (m.tipo === "egreso") {
        const categoria = m.categoria || "Otros Gastos Directos";
        return { grupo: categoriaAGrupo(data.categoriasGasto, categoria), categoria };
      }
      return { grupo: "Ingresos", categoria: m.categoria || CANAL_INGRESO_OTROS };
    },
    [data.categoriasGasto],
  );

  const delPeriodo = useMemo(
    () =>
      data.movimientosContables.filter((m) => {
        if (m.tipo !== "ingreso" && m.tipo !== "egreso") return false;
        const dia = diaCaja(m.fecha);
        return dia >= desde && dia <= hasta;
      }),
    [data.movimientosContables, desde, hasta],
  );

  // Canales de ingreso: los configurados más los que aparezcan en el período.
  const canales = useMemo(() => {
    const s = new Set(data.categoriasIngreso.map((c) => c.nombre));
    for (const m of delPeriodo) if (m.tipo === "ingreso") s.add(m.categoria || CANAL_INGRESO_OTROS);
    return [...s].sort();
  }, [data.categoriasIngreso, delPeriodo]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const [clave, valor] = clasificacion === "todas" ? ["todas", ""] : [clasificacion.slice(0, clasificacion.indexOf(":")), clasificacion.slice(clasificacion.indexOf(":") + 1)];
    return delPeriodo.filter((m) => {
      const c = clasificar(m);
      if (clave === "tipo" && m.tipo !== valor) return false;
      if (clave === "canal" && (m.tipo !== "ingreso" || c.categoria !== valor)) return false;
      if (clave === "grupo" && (m.tipo !== "egreso" || c.grupo !== valor)) return false;
      if (clave === "cat" && (m.tipo !== "egreso" || c.categoria !== valor)) return false;
      if (q) {
        const texto = `${m.descripcion} ${m.categoria || ""} ${m.contraparte || ""} ${m.numeroFactura || ""} ${m.creadoPor || ""}`.toLowerCase();
        if (!texto.includes(q)) return false;
      }
      return true;
    });
  }, [delPeriodo, clasificacion, busqueda, clasificar]);

  // Saldo acumulado en orden cronológico (fecha del cargo/abono, y a igual
  // fecha, el que se registró primero).
  const saldos = useMemo(() => {
    const cron = [...filtrados].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn));
    const mapa = new Map<string, number>();
    let saldo = 0;
    for (const m of cron) {
      saldo += m.tipo === "ingreso" ? m.monto : -m.monto;
      mapa.set(m.id, saldo);
    }
    return mapa;
  }, [filtrados]);

  const ordenados = useMemo(() => {
    const s = [...filtrados].sort((a, b) => {
      const d =
        orden === "monto"
          ? a.monto - b.monto
          : orden === "creadoEn"
            ? a.creadoEn.localeCompare(b.creadoEn)
            : a.fecha.localeCompare(b.fecha) || a.creadoEn.localeCompare(b.creadoEn);
      return asc ? d : -d;
    });
    return s;
  }, [filtrados, orden, asc]);

  const totales = useMemo(() => {
    let abonos = 0;
    let cargos = 0;
    for (const m of filtrados) {
      if (m.tipo === "ingreso") abonos += m.monto;
      else cargos += m.monto;
    }
    return { abonos, cargos, neto: abonos - cargos };
  }, [filtrados]);

  const ordenarPor = (o: Orden) => {
    if (orden === o) setAsc(!asc);
    else {
      setOrden(o);
      setAsc(o === "fecha");
    }
    setVisibles(PAGINA);
  };
  const flecha = (o: Orden) => (orden === o ? (asc ? " ▲" : " ▼") : "");
  const thOrden = (o: Orden, label: string, alinear?: "right") => (
    <th
      onClick={() => ordenarPor(o)}
      style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap", textAlign: alinear }}
      title="Ordenar"
    >
      {label}
      {flecha(o)}
    </th>
  );
  const conSaldo = orden === "fecha";
  const resetPagina = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setVisibles(PAGINA);
  };

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Libro Diario</h2>

      <div className="toolbar" style={{ flexWrap: "wrap", gap: 8 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          Desde
          <input type="date" value={desde} max={hasta} onChange={(e) => resetPagina(setDesde)(e.target.value)} />
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          Hasta
          <input type="date" value={hasta} min={desde} onChange={(e) => resetPagina(setHasta)(e.target.value)} />
        </label>
        <Desplegable value={clasificacion} onChange={(e) => resetPagina(setClasificacion)(e.target.value)}>
          <option value="todas">Todas las cuentas</option>
          <option value="tipo:ingreso">Todos los ingresos</option>
          <option value="tipo:egreso">Todos los egresos</option>
          <optgroup label="Ingresos por canal">
            {canales.map((c) => (
              <option key={c} value={`canal:${c}`}>
                {c}
              </option>
            ))}
          </optgroup>
          {GRUPOS_GASTO_EERR.map((g) => (
            <optgroup key={g.grupo} label={g.grupo}>
              <option value={`grupo:${g.grupo}`}>{g.grupo} (todo el grupo)</option>
              {data.categoriasGasto
                .filter((c) => c.grupo === g.grupo)
                .map((c) => (
                  <option key={c.id} value={`cat:${c.nombre}`}>
                    {c.nombre}
                  </option>
                ))}
            </optgroup>
          ))}
        </Desplegable>
        <input
          placeholder="Buscar por descripción, contraparte, N° factura..."
          value={busqueda}
          onChange={(e) => resetPagina(setBusqueda)(e.target.value)}
          style={{ flex: 1, minWidth: 200 }}
        />
      </div>

      <div className="stat-grid" style={{ marginBottom: 20 }}>
        <div className="stat-card ok">
          <div className="num">{fmtCLP(totales.abonos)}</div>
          <div className="lbl">Abonos (ingresos)</div>
        </div>
        <div className="stat-card bad">
          <div className="num">{fmtCLP(totales.cargos)}</div>
          <div className="lbl">Cargos (egresos)</div>
        </div>
        <div className="stat-card">
          <div className="num">{fmtCLP(totales.neto)}</div>
          <div className="lbl">Neto del período · {filtrados.length} movimientos</div>
        </div>
      </div>

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {thOrden("fecha", "Fecha")}
              {thOrden("creadoEn", "Registrado")}
              <th>Descripción</th>
              <th>Clasificación</th>
              <th>Estado</th>
              {thOrden("monto", "Cargo", "right")}
              {thOrden("monto", "Abono", "right")}
              {conSaldo && <th style={{ textAlign: "right" }}>Saldo</th>}
            </tr>
          </thead>
          <tbody>
            {ordenados.length === 0 ? (
              <tr>
                <td colSpan={conSaldo ? 8 : 7}>
                  <div className="empty">Sin movimientos en el período</div>
                </td>
              </tr>
            ) : (
              ordenados.slice(0, visibles).map((m) => {
                const c = clasificar(m);
                const saldo = saldos.get(m.id) || 0;
                return (
                  <tr key={m.id}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {fmtFecha(m.fecha)}
                      {m.fechaPago && diaCaja(m.fechaPago) !== diaCaja(m.fecha) && (
                        <div style={{ fontSize: 12, color: "var(--gray)" }}>Pagado {fmtFecha(m.fechaPago)}</div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {fmtFecha(m.creadoEn)}
                      <div style={{ fontSize: 12, color: "var(--gray)" }}>
                        {fmtHora(m.creadoEn)}
                        {m.creadoPor ? ` · ${m.creadoPor}` : ""}
                      </div>
                    </td>
                    <td style={{ maxWidth: 200 }}>
                      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={m.descripcion}>
                        {m.descripcion}
                      </div>
                      {(m.contraparte || m.tipoDocumento || m.numeroFactura) && (
                        <div style={{ fontSize: 12, color: "var(--gray)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {[m.contraparte, m.tipoDocumento || m.numeroFactura ? `${m.tipoDocumento || "Doc."} ${m.numeroFactura || ""}`.trim() : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      )}
                      {m.documentoUrl && (
                        <a href={m.documentoUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>
                          Ver documento
                        </a>
                      )}
                    </td>
                    <td style={{ minWidth: 140, maxWidth: 170 }}>
                      {c.categoria}
                      <div style={{ fontSize: 12, color: "var(--gray)" }}>{c.grupo}</div>
                    </td>
                    <td>
                      <span className={`status-pill ${ESTADO_OK.has(m.estado) ? "ok" : "warn"}`} style={{ whiteSpace: "nowrap" }}>
                        {ESTADO_LABEL[m.estado] || m.estado}
                      </span>
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap", color: "var(--red)" }}>
                      {m.tipo === "egreso" ? fmtCLP(m.monto) : ""}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap", color: "var(--green)" }}>
                      {m.tipo === "ingreso" ? fmtCLP(m.monto) : ""}
                    </td>
                    {conSaldo && (
                      <td style={{ textAlign: "right", whiteSpace: "nowrap", fontWeight: 600, color: saldo < 0 ? "var(--red)" : undefined }}>
                        {fmtCLP(saldo)}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {ordenados.length > visibles && (
        <div style={{ textAlign: "center", marginTop: 12 }}>
          <button className="btn" onClick={() => setVisibles((v) => v + PAGINA)}>
            Mostrar más ({ordenados.length - visibles} restantes)
          </button>
        </div>
      )}
    </div>
  );
}
