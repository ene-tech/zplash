"use client";

import { useAppUi } from "@/context/AppContext";
import OperadorFoundResult from "@/components/OperadorFoundResult";
import OperadorNotFoundResult from "@/components/OperadorNotFoundResult";

export default function OperadorResult({ clearPlate, codigoDescuento }: { clearPlate: () => void; codigoDescuento?: string }) {
  const { ui } = useAppUi();
  const r = ui.operResult;
  if (!r) return null;
  if (r.found) return <OperadorFoundResult key={r.cliente.id} cliente={r.cliente} clearPlate={clearPlate} codigoDescuento={codigoDescuento} />;
  return <OperadorNotFoundResult plate={r.plate} clearPlate={clearPlate} codigoDescuento={codigoDescuento} />;
}
