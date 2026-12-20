"use client";

import { useMemo } from "react";
import { useAppData } from "@/context/AppContext";
import { leerCorreoCuenta } from "./correoCuenta";

// Correo de la cuenta que recibe el cupón o descuento. Muestra qué autos tiene
// registrados ese correo: un typo lo dejaría en una cuenta que nadie abre.
export default function CorreoCuentaField({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  const { data } = useAppData();
  const leido = leerCorreoCuenta(valor);
  const correo = leido.ok ? leido.email : undefined;
  const patentes = useMemo(
    () => (correo ? data.clientes.filter((c) => c.patente && c.email?.trim().toLowerCase() === correo).map((c) => c.patente) : []),
    [data.clientes, correo]
  );

  return (
    <div className="field">
      <label>Correo del cliente (opcional)</label>
      <input type="email" value={valor} onChange={(e) => onChange(e.target.value)} placeholder="cliente@correo.cl" autoComplete="off" />
      <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 12, marginTop: 4 }}>
        {!correo
          ? "Le aparece en “Mis tickets y cupones” al entrar a Mi Cuenta con ese correo."
          : patentes.length
            ? `Autos registrados con este correo: ${patentes.join(", ")}.`
            : "Ningún auto registrado con este correo. Revisa que esté bien escrito: lo verá cuando entre a Mi Cuenta con él."}
      </div>
    </div>
  );
}
