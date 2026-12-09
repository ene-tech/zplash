"use client";

import { useAppData } from "@/context/AppContext";
import { useState } from "react";
import { descargarCierre, descargarCierrePos, descargarFacturables, ventasPosDelPeriodo } from "@/lib/logic";
import { lineasDeVentas } from "@/lib/serverActions";
import { todayYMD } from "@/lib/helpers";
import { useCierreData } from "@/components/tabs/cierre/useCierreData";
import { DetalleVentaYMetodosPago } from "@/components/tabs/cierre/DetalleVentaYMetodosPago";
import { FacturasPendientesTablas } from "@/components/tabs/cierre/FacturasPendientesTablas";
import { ServiciosAdicionalesPeriodoTabla } from "@/components/tabs/cierre/ServiciosAdicionalesPeriodoTabla";
import { ClientesFacturaTabla } from "@/components/tabs/cierre/ClientesFacturaTabla";
import { DetalleIngresosTabla } from "@/components/tabs/cierre/DetalleIngresosTabla";
import { ArqueoDia } from "@/components/tabs/cierre/ArqueoDia";

export default function CierreTab() {
  // useCierreData igual se llama siempre (reglas de hooks): con `ventas`/
  // `ingresos`/`movimientosContables` todavía vacíos (oleada "historial" sin
  // llegar, ver AppContext) solo calcula puros ceros, no falla.
  const r = useCierreData();
  const { loadingHistorial } = useAppData();
  const [descargando, setDescargando] = useState<"tunel" | "tienda" | null>(null);

  // Túnel y tienda (POS) se descargan en archivos separados. Las líneas de
  // producto del POS no vienen en AppData (venta_items crece con cada venta):
  // se piden recién al descargar, solo las del período. El cierre del túnel
  // también las necesita, para dejar fuera las devoluciones del POS.
  const descargar = async (cual: "tunel" | "tienda") => {
    setDescargando(cual);
    try {
      const ids = ventasPosDelPeriodo(r.data.ventas, r.desde, r.hasta).map((v) => v.id);
      const items = await lineasDeVentas(ids);
      if (cual === "tunel") descargarCierre(r.data, r.desde, r.hasta, items);
      else descargarCierrePos(r.data, r.desde, r.hasta, items);
    } catch {
      window.alert("No se pudo traer el detalle del POS. Revisa la conexión e inténtalo de nuevo.");
    } finally {
      setDescargando(null);
    }
  };

  if (loadingHistorial) {
    return <div className="empty">Cargando historial de ventas e ingresos…</div>;
  }

  return (
    <div>
      <div className="toolbar">
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={{ fontSize: 11, color: "var(--gray)", textTransform: "uppercase" }}>Desde</label>
          <input
            type="date"
            value={r.desde}
            style={{ maxWidth: 170 }}
            onChange={(e) => r.patchUi({ cierreDesde: e.target.value })}
          />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label style={{ fontSize: 11, color: "var(--gray)", textTransform: "uppercase" }}>Hasta</label>
          <input
            type="date"
            value={r.hasta}
            style={{ maxWidth: 170 }}
            onChange={(e) => r.patchUi({ cierreHasta: e.target.value })}
          />
        </div>
        <button
          className="btn ghost"
          style={{ alignSelf: "flex-end" }}
          onClick={() => r.patchUi({ cierreDesde: todayYMD(), cierreHasta: todayYMD() })}
        >
          Hoy
        </button>
        <button className="btn" style={{ alignSelf: "flex-end" }} disabled={!!descargando} onClick={() => descargar("tunel")}>
          {descargando === "tunel" ? "Preparando…" : "Descargar cierre Túnel (Excel)"}
        </button>
        <button className="btn" style={{ alignSelf: "flex-end" }} disabled={!!descargando} onClick={() => descargar("tienda")}>
          {descargando === "tienda" ? "Preparando…" : "Descargar cierre Tienda (Excel)"}
        </button>
      </div>
      <div className="stat-grid">
        <div className="stat-card">
          <div className="num">{r.ingresosPeriodo.length}</div>
          <div className="lbl">Ingresos en el período</div>
        </div>
        <div className="stat-card ok">
          <div className="num">{r.autosConPlan}</div>
          <div className="lbl">Autos con plan vigente</div>
        </div>
        <div className="stat-card bad">
          <div className="num">{r.sinPlan}</div>
          <div className="lbl">Autos por Lavado Tunel / Uso Aspirado</div>
        </div>
        <div className="stat-card">
          <div className="num">{r.nuevosPeriodo.length}</div>
          <div className="lbl">Cantidad de Clientes Nuevos Registrados</div>
        </div>
        <div className="stat-card">
          <div className="num">{r.ventasPeriodo.length}</div>
          <div className="lbl">Cantidad de Ventas</div>
        </div>
      </div>

      {/* El arqueo/cierre es de a un día: solo aparece cuando el período
          elegido arriba es un único día (botón "Hoy", o Desde = Hasta). */}
      {r.desde === r.hasta && (
        <ArqueoDia
          dia={r.desde}
          ventasDia={r.ventasPeriodo}
          ingresosDia={r.ingresosPeriodo}
          movimientosManualesDia={r.ingresosContablesPeriodo}
          metodosPago={r.metodosPago}
          cantidadVentas={r.totalCantidadVentas}
          totalVentas={r.totalMontoVentas}
        />
      )}

      <DetalleVentaYMetodosPago
        filasVenta={r.filasVenta}
        totalCantidadVentas={r.totalCantidadVentas}
        totalMontoVentas={r.totalMontoVentas}
        modificacionesAdmin={r.modificacionesAdmin}
        otrasVentas={r.otrasVentas}
        metodosPago={r.metodosPago}
        totalCantidadMetodosPago={r.totalCantidadMetodosPago}
        totalMontoMetodosPago={r.totalMontoMetodosPago}
      />

      <div className="stat-grid" style={{ marginBottom: 24 }}>
        <div className="stat-card">
          <div className="num">{r.ingresosPeriodo.length}</div>
          <div className="lbl">Vehículos ingresados</div>
        </div>
        <div className="stat-card">
          <div className="num">{r.autosServiciosAdicionales}</div>
          <div className="lbl">Autos con servicios adicionales</div>
        </div>
        <div className="stat-card">
          <div className="num">{r.autosConCupon}</div>
          <div className="lbl">Vehículos con cupón Venta Empresa</div>
        </div>
        <div className="stat-card warn">
          <div className="num">{r.facturaPendientesPeriodo.length}</div>
          <div className="lbl">Facturas pendientes de emitir</div>
        </div>
      </div>

      <FacturasPendientesTablas facturaPendientesPeriodo={r.facturaPendientesPeriodo} facturasEmpresaPeriodo={r.facturasEmpresaPeriodo} marcarEmitida={r.marcarEmitida} emitirFactura={r.emitirFactura} />

      <ServiciosAdicionalesPeriodoTabla items={r.serviciosAdicionalesItems} />

      <ClientesFacturaTabla
        facturaFiltrados={r.facturaFiltrados}
        montosAFacturar={r.montosAFacturar}
        facturaSearch={r.ui.facturaSearch || ""}
        onSearchChange={(v) => r.patchUi({ facturaSearch: v })}
        onDescargar={() => descargarFacturables(r.data, r.facturaFiltrados, r.desde, r.hasta)}
      />

      <DetalleIngresosTabla ingresosPeriodo={r.ingresosPeriodo} clientes={r.data.clientes} />
    </div>
  );
}
