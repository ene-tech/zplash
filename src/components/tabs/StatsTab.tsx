"use client";

import { useState } from "react";
import { useAppData, useHistorialRango } from "@/context/AppContext";
import { useStatsData } from "@/components/tabs/stats/useStatsData";
import { RecorridoEtapas } from "@/components/tabs/stats/RecorridoEtapas";
import { StatsResumenGlobal } from "@/components/tabs/stats/StatsResumenGlobal";
import { StatsResumenPeriodo } from "@/components/tabs/stats/StatsResumenPeriodo";
import { StatsPacksLavados } from "@/components/tabs/stats/StatsPacksLavados";
import { StatsUsoPlanes } from "@/components/tabs/stats/StatsUsoPlanes";
import { StatsVentasQr } from "@/components/tabs/stats/StatsVentasQr";
import { StatsTicketsCampanas } from "@/components/tabs/stats/StatsTicketsCampanas";
import { ticketsYCampanas } from "@/components/tabs/stats/ticketsYCampanas";

export default function StatsTab() {
  // Mismo motivo que en CierreTab: se llama siempre, aunque ventas/ingresos
  // todavía no lleguen (oleada "historial", ver AppContext).
  const r = useStatsData();
  const { loadingHistorial } = useAppData();
  // Este dashboard es histórico por definición: "ingresos históricos", el
  // programa de referidos, los tickets vencidos por lote y el ciclo Woo
  // recorren todo `ingresos`/`ventas`/`cupones`, no el período elegido. Se
  // pide todo al abrir la pestaña, que es exactamente lo que el login dejó de
  // traer (ver loadHistorial).
  const ampliando = useHistorialRango(null);
  // Sub-pestaña local y no un módulo propio: el permiso que corresponde es el
  // mismo "stats" que ya habilita este tab, y agregar un Modulo nuevo dejaría
  // la pantalla invisible en producción hasta que Gerencia se lo asigne a
  // mano a cada perfil (los perfiles guardan su lista de módulos en la base).
  const [vista, setVista] = useState<"resumen" | "recorrido">("resumen");

  const pestanas = (
    <div className="tabs">
      <div className={`tab ${vista === "resumen" ? "active" : ""}`} onClick={() => setVista("resumen")}>
        <span className="tab-label">Resumen</span>
      </div>
      <div className={`tab ${vista === "recorrido" ? "active" : ""}`} onClick={() => setVista("recorrido")}>
        <span className="tab-label">Recorrido del cliente</span>
      </div>
    </div>
  );

  // El embudo tiene su propio aviso de carga por fila, así que no se bloquea
  // entero esperando la oleada pesada como sí hace el resumen.
  if (vista === "recorrido") {
    return (
      <div>
        {pestanas}
        {ampliando ? <div className="empty">Cargando historial de ventas e ingresos…</div> : <RecorridoEtapas />}
      </div>
    );
  }

  if (loadingHistorial || ampliando) {
    return (
      <div>
        {pestanas}
        <div className="empty">Cargando historial de ventas e ingresos…</div>
      </div>
    );
  }

  const referidos = r.data.cupones.filter((c) => c.nombreLote.startsWith("Referido - "));
  // Los códigos de referido (oct-2026) los emite una regla y nacen abiertos: no
  // son patentes que llegaron, recién cuentan cuando un amigo los canjea.
  const esCodigo = (c: (typeof referidos)[number]) => !!c.creadoPor?.startsWith("regla-whatsapp:");
  const porLink = referidos.filter((c) => !esCodigo(c));
  const codigos = referidos.filter(esCodigo);
  const premios = r.data.cupones.filter((c) => c.nombreLote.startsWith("Premio referido - ")).length;

  return (
    <div>
      {pestanas}
      <StatsResumenGlobal
        clientesTotales={r.data.clientes.length}
        ingresosHoy={r.ingresosHoy}
        ingresosMes={r.ingresosMes}
        clientesNuevosMes={r.clientesNuevosMes}
        ingresosHistoricos={r.data.ingresos.length}
        porVencer={r.porVencer}
        vencidos={r.vencidos}
        vencidosWeb={r.vencidosWeb}
        vencidosLocal={r.vencidosLocal}
        sinPlan={r.sinPlan}
        vigentes={r.vigentes.length}
        vigentesWeb={r.vigentesWeb}
        vigentesLocal={r.vigentesLocal}
        vigentesRenovacionAuto={r.vigentesRenovacionAuto}
      />

      <StatsResumenPeriodo
        patchUi={r.patchUi}
        desde={r.desde}
        hasta={r.hasta}
        promedioLavadosDiariosPeriodo={r.promedioLavadosDiariosPeriodo}
        montoTotalPeriodo={r.montoTotalPeriodo}
        conPlan={r.conPlan}
        por9990={r.por9990}
        ticketGratis={r.ticketGratis}
        ticketPagado={r.ticketPagado}
        limpiezasCompletas={r.limpiezasCompletas}
        pctPlanes={r.pctPlanes}
        pct9990={r.pct9990}
        pctTickets={r.pctTickets}
        pctLimpiezas={r.pctLimpiezas}
        montoPlanes={r.montoPlanes}
        montoPor9990={r.montoPor9990}
        montoTickets={r.montoTickets}
        montoLimpiezas={r.montoLimpiezas}
        montoOtros={r.montoOtros}
        pctMontoPlanes={r.pctMontoPlanes}
        pctMonto9990={r.pctMonto9990}
        pctMontoTickets={r.pctMontoTickets}
        pctMontoLimpiezas={r.pctMontoLimpiezas}
        pctMontoOtros={r.pctMontoOtros}
        pasadasTunel={r.pasadasTunel}
        valorPromedioPasadaTunel={r.valorPromedioPasadaTunel}
      />

      <StatsPacksLavados packsLavados={r.packsLavados} upgradesPack={r.upgradesPack} />

      <StatsTicketsCampanas {...ticketsYCampanas(r.data.cupones, r.desde, r.hasta)} />

      <StatsVentasQr
        ventasQrCantidad={r.ventasQrCantidad}
        montoQr={r.montoQr}
        pctMontoQrDePlanes={r.pctMontoQrDePlanes}
        rankingQr={r.rankingQr}
      />

      {/* Cupones "Referido - PATENTEQUEINVITÓ" (ver lib/referidos.ts): los del
          link ?ref= nacen atados a la patente del amigo; los códigos los emite
          la regla del lavado / 1ª pasada del mes con plan. Un canje de
          cualquiera de los dos genera un premio al día siguiente (cron).
          Histórico, no sigue el período de arriba. */}
      <h3 style={{ fontSize: 16, color: "var(--gold)", margin: "24px 0 10px" }}>Programa de referidos</h3>
      <div className="stat-grid">
        <div className="stat-card">
          <div className="num">{codigos.length}</div>
          <div className="lbl">Códigos de referido entregados</div>
        </div>
        <div className="stat-card ok">
          <div className="num">{codigos.filter((c) => c.usado).length}</div>
          <div className="lbl">Códigos canjeados por un amigo</div>
        </div>
        <div className="stat-card">
          <div className="num">{porLink.length}</div>
          <div className="lbl">Patentes llegadas por link (canjeadas: {porLink.filter((c) => c.usado).length})</div>
        </div>
        <div className="stat-card ok">
          <div className="num">{premios}</div>
          <div className="lbl">Premios emitidos al que invitó</div>
        </div>
      </div>

      <StatsUsoPlanes
        promedioVisitasPlan={r.promedioVisitasPlan}
        clientesConPlanCantidad={r.clientesConPlan.length}
        filasDistribucion={r.filasDistribucion}
        top10={r.top10}
        bottom10={r.bottom10}
        perdiendoPlanWoo={r.perdiendoPlanWoo}
      />
    </div>
  );
}
