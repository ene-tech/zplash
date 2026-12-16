"use client";

import dynamic from "next/dynamic";
import { useApp } from "@/context/AppContext";
import Topbar from "@/components/Topbar";
import MovimientoContableTab from "@/components/tabs/MovimientoContableTab";
import GastoEstadoTab from "@/components/tabs/GastoEstadoTab";
import CuentasPorPagarTab from "@/components/tabs/CuentasPorPagarTab";
import CuentasPorCobrarTab from "@/components/tabs/CuentasPorCobrarTab";
import EERRTab from "@/components/tabs/EERRTab";
import ContabilidadConfigTab from "@/components/tabs/ContabilidadConfigTab";
import ConciliacionBancariaTab from "@/components/tabs/ConciliacionBancariaTab";
import ProveedoresTab from "@/components/tabs/ProveedoresTab";
import type { Modulo } from "@/types";
import { ArrowDownCircle, Receipt, ArrowUpCircle, Banknote, HandCoins, Wallet, Landmark, FileBarChart, Settings, Truck, FileText, Building2, FileInput, BookOpen, PiggyBank, FileMinus, type LucideIcon } from "lucide-react";

// Accesos a las mismas pestañas de Admin, para no salir de Contabilidad.
const FacturasTab = dynamic(() => import("@/components/tabs/FacturasTab"));
const EmpresasTab = dynamic(() => import("@/components/tabs/EmpresasTab"));
const FacturasCompraTab = dynamic(() => import("@/components/tabs/FacturasCompraTab"));
const LibroDiarioTab = dynamic(() => import("@/components/tabs/LibroDiarioTab"));
const CajaChicaTab = dynamic(() => import("@/components/tabs/CajaChicaTab"));
const NotasCreditoTab = dynamic(() => import("@/components/tabs/NotasCreditoTab"));

// modulo: si la pestaña pide un módulo aparte de "contabilidad" (Facturas y
// Empresas van con el de Empresas, igual que en AdminView).
const TABS: { id: string; label: string; icon: LucideIcon; modulo?: Modulo }[] = [
  { id: "egreso", label: "Egresos / Gastos", icon: ArrowDownCircle },
  { id: "rendiciones", label: "Rendiciones", icon: Receipt },
  { id: "caja_chica", label: "Caja chica", icon: PiggyBank },
  { id: "ingreso", label: "Ingresos fuera de la operación", icon: ArrowUpCircle },
  { id: "cuenta_por_cobrar", label: "Cuentas por Cobrar", icon: HandCoins },
  { id: "cuenta_por_pagar", label: "Cuentas por Pagar", icon: Wallet },
  { id: "conciliacion", label: "Conciliación Bancaria", icon: Landmark },
  { id: "proveedores", label: "Proveedores", icon: Truck },
  { id: "libro_diario", label: "Libro Diario", icon: BookOpen },
  { id: "eerr", label: "EERR", icon: FileBarChart },
  { id: "flujo_caja", label: "Flujo de Caja", icon: Banknote },
  { id: "facturas", label: "Facturas", icon: FileText, modulo: "empresas_facturacion" },
  { id: "notas_credito", label: "Notas de crédito", icon: FileMinus },
  { id: "empresas_facturacion", label: "Empresas", icon: Building2, modulo: "empresas_facturacion" },
  { id: "facturas_compra", label: "Facturas de compra", icon: FileInput },
  { id: "config", label: "Configuración", icon: Settings },
];

// Pestañas que no leen data.movimientosContables: no esperan el historial.
const SIN_HISTORIAL = new Set(["config", "proveedores", "facturas", "empresas_facturacion", "facturas_compra"]);

export default function ContabilidadView() {
  const { ui, patchUi, logout, loadingHistorial } = useApp();
  const modulos = ui.perfilActual?.modulos || [];
  const tabs = TABS.filter((t) => !t.modulo || modulos.includes(t.modulo));
  const tabActual = tabs.find((t) => t.id === ui.contabilidadTab) || tabs[0];

  return (
    <>
      <Topbar
        mode={`Contabilidad · ${ui.perfilActual?.nombre || ""}`}
        onLogout={() => logout()}
        onBack={() => patchUi({ view: "hub" })}
      />
      <div className="content">
        <div className="sidebar-layout">
          <div className="tabs-sidebar">
            {tabs.map((t) => (
              <div
                key={t.id}
                className={`tab ${ui.contabilidadTab === t.id ? "active" : ""}`}
                onClick={() => patchUi({ contabilidadTab: t.id })}
                title={t.label}
              >
                <t.icon />
                <span className="tab-label">{t.label}</span>
              </div>
            ))}
          </div>
          <div className="sidebar-content">
            {/* Todas las pestañas salvo "config" leen `data.movimientosContables`
                (saldos, EERR, cuentas por cobrar/pagar, conciliación) — llega en
                la oleada "historial" (ver AppContext). Se gatea el panel entero
                en vez de cada pestaña por separado porque es más fácil de
                mantener correcto y Contabilidad no es una vista de uso
                instantáneo como Clientes u Operador. Ver diagnóstico de
                performance 2026-08-10. */}
            {loadingHistorial && !SIN_HISTORIAL.has(tabActual.id) ? (
              <div className="empty">Cargando historial contable…</div>
            ) : tabActual.id === "facturas" ? (
              <FacturasTab />
            ) : tabActual.id === "empresas_facturacion" ? (
              <EmpresasTab />
            ) : tabActual.id === "notas_credito" ? (
              <NotasCreditoTab />
            ) : tabActual.id === "facturas_compra" ? (
              <FacturasCompraTab />
            ) : tabActual.id === "config" ? (
              <ContabilidadConfigTab />
            ) : tabActual.id === "proveedores" ? (
              <ProveedoresTab />
            ) : tabActual.id === "caja_chica" ? (
              <CajaChicaTab />
            ) : tabActual.id === "libro_diario" ? (
              <LibroDiarioTab />
            ) : tabActual.id === "eerr" ? (
              <EERRTab />
            ) : tabActual.id === "flujo_caja" ? (
              // Mismo cuadro que el EERR pero en base caja — ver EERRTab.
              <EERRTab caja />
            ) : tabActual.id === "rendiciones" ? (
              <GastoEstadoTab estado="x_rendir" titulo="Rendiciones" />
            ) : tabActual.id === "cuenta_por_pagar" ? (
              <CuentasPorPagarTab />
            ) : tabActual.id === "cuenta_por_cobrar" ? (
              <CuentasPorCobrarTab />
            ) : tabActual.id === "conciliacion" ? (
              <ConciliacionBancariaTab />
            ) : (
              <MovimientoContableTab tipo={tabActual.id === "ingreso" ? "ingreso" : "egreso"} titulo={tabActual.label} />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
