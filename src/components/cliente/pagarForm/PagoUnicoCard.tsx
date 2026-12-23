"use client";

import { useState } from "react";
import { fmtCLP, isValidPatente, normPlate } from "@/lib/helpers";
import { CampoCelular } from "./CampoCelular";
import { CamposDocumento } from "./CamposDocumento";
import { useDatosDocumento } from "./useDatosDocumento";
import type { DatosDocumento, TipoPago } from "./usePagarForm";
import Patente from "@/components/cliente/Patente";

type Paso = "patente" | "documento";

// Tarjeta de pago directo para un ítem sin búsqueda previa (viene de un
// link con ?item=lavado_unico o ?item=aspirado): primero pide la patente,
// después si quiere boleta o factura (y si es factura, los datos de la
// empresa, ver useDatosDocumento), y recién ahí cobra ese único ítem.
export function PagoUnicoCard({
  icono,
  titulo,
  precio,
  tipo,
  patente,
  setPatente,
  telefono,
  setTelefono,
  err,
  pagando,
  onPagar,
  onPagarGuardandoTarjeta,
}: {
  icono: string;
  titulo: string;
  precio: number;
  tipo: TipoPago;
  patente: string;
  setPatente: (v: string) => void;
  telefono: string;
  setTelefono: (v: string) => void;
  err: string;
  pagando: string | null;
  onPagar: (tipo: TipoPago, datosDocumento: DatosDocumento) => void;
  /** Lavado o pack: con la casilla marcada se paga guardando la tarjeta para
   * próximas compras (Oneclick, sin plan ni cobros automáticos). Sin esta
   * prop (aspirado) la casilla no aparece. */
  onPagarGuardandoTarjeta?: (email: string) => void;
}) {
  const [paso, setPaso] = useState<Paso>("patente");
  const [errPaso, setErrPaso] = useState("");
  const doc = useDatosDocumento();
  // Marcada por defecto: es lo que deja la próxima compra en un toque. Solo
  // con Boleta: la factura necesita los datos de la empresa, que viajan por
  // Webpay.
  const [guardarTarjeta, setGuardarTarjeta] = useState(true);
  const [correo, setCorreo] = useState("");
  const conCasilla = !!onPagarGuardandoTarjeta && doc.tipoDocumento === "Boleta";

  function continuar() {
    if (!isValidPatente(normPlate(patente))) {
      setErrPaso("Patente inválida. Ej: AB1234 o ABCD12.");
      return;
    }
    setErrPaso("");
    setPaso("documento");
  }

  function pagar() {
    const datosDocumento = doc.validar();
    if (!datosDocumento) return;
    if (conCasilla && guardarTarjeta && onPagarGuardandoTarjeta) {
      onPagarGuardandoTarjeta(correo);
      return;
    }
    onPagar(tipo, datosDocumento);
  }

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <p style={{ color: "var(--gray)", fontSize: 13.5, marginBottom: 6 }}>Vas a pagar:</p>
      <h3 style={{ marginBottom: 10 }}>
        {icono} {titulo}
      </h3>
      <div className="price-row" style={{ marginBottom: 14 }}>
        <span className="new">{fmtCLP(precio)}</span>
      </div>

      {paso === "patente" ? (
        <>
          <input
            className="plate-input patente-cl-input"
            value={patente}
            onChange={(e) => setPatente(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && continuar()}
            placeholder="AB1234"
            maxLength={6}
            style={{ marginBottom: 10 }}
          />
          <div className="err">{errPaso || err}</div>
          <button className="btn" onClick={continuar}>
            Continuar
          </button>
        </>
      ) : (
        <>
          <div className="field">
            <label>Patente</label>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Patente patente={patente} />
              <button
                type="button"
                className="btn ghost"
                style={{ marginTop: 0, padding: "6px 10px", fontSize: 12.5 }}
                onClick={() => setPaso("patente")}
              >
                Cambiar
              </button>
            </div>
          </div>

          <CampoCelular value={telefono} onChange={setTelefono} />
          <CamposDocumento d={doc} />

          {conCasilla && (
            <div style={{ marginBottom: 14 }}>
              {/* Fuera de .field a propósito: ese estilo pone los label en
                  mayúsculas chicas y los input a todo el ancho. */}
              <label
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-start",
                  cursor: "pointer",
                  fontWeight: 500,
                  fontSize: 14,
                  lineHeight: 1.4,
                  textTransform: "none",
                  letterSpacing: "normal",
                }}
              >
                <input
                  type="checkbox"
                  checked={guardarTarjeta}
                  onChange={(e) => setGuardarTarjeta(e.target.checked)}
                  style={{ width: 18, height: 18, flex: "0 0 auto", marginTop: 1, accentColor: "var(--gold, #FFC72C)" }}
                />
                <span>
                  Guardar mi tarjeta para comprar en un toque la próxima vez.
                  <span style={{ display: "block", color: "var(--gray)", fontSize: 12.5, fontWeight: 400, marginTop: 3 }}>
                    No es un plan ni una suscripción: solo se cobra cuando tú compras. Puedes eliminarla cuando quieras en Mi Cuenta.
                  </span>
                </span>
              </label>
              {guardarTarjeta && (
                <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
                  <input
                    type="email"
                    value={correo}
                    onChange={(e) => setCorreo(e.target.value)}
                    placeholder="Tu correo (para entrar a Mi Cuenta)"
                    autoComplete="email"
                    aria-label="Tu correo"
                  />
                </div>
              )}
            </div>
          )}

          <div className="err">{doc.error || err}</div>
          <button className="btn" onClick={pagar} disabled={pagando !== null}>
            {pagando === tipo ? "Redirigiendo..." : conCasilla && guardarTarjeta ? "Pagar y guardar tarjeta" : "Pagar ahora"}
          </button>
        </>
      )}
    </div>
  );
}
