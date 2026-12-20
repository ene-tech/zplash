"use client";

import { useRef } from "react";
import { useAppData } from "@/context/AppContext";
import { PLAN_X3, beneficioCupon, fmtCLP } from "@/lib/helpers";
import { useOperadorNotFoundResult } from "@/components/operador/useOperadorNotFoundResult";
import { QrPlanConTarjeta } from "@/components/operador/OperadorFoundOfertas";
import AvisoPlanAMedias from "@/components/operador/AvisoPlanAMedias";
import { usePlanAMedias } from "@/components/operador/usePlanAMedias";
import Desplegable from "@/components/ui/desplegable";

export default function OperadorNotFoundResult({
  plate,
  clearPlate,
  codigoDescuento,
}: {
  plate: string;
  clearPlate: () => void;
  codigoDescuento?: string;
}) {
  const { patchUi, guardando } = useAppData();
  const qNombreRef = useRef<HTMLInputElement>(null);
  const qTelefonoRef = useRef<HTMLInputElement>(null);
  const qEmailRef = useRef<HTMLInputElement>(null);
  const qVehiculoRef = useRef<HTMLInputElement>(null);
  const qRazonSocialRef = useRef<HTMLInputElement>(null);
  const qRutRef = useRef<HTMLInputElement>(null);
  const qDireccionRef = useRef<HTMLInputElement>(null);
  const qGiroRef = useRef<HTMLInputElement>(null);
  const qCuponRef = useRef<HTMLInputElement>(null);

  const r = useOperadorNotFoundResult(plate, clearPlate, codigoDescuento, {
    qNombreRef,
    qTelefonoRef,
    qEmailRef,
    qVehiculoRef,
    qRazonSocialRef,
    qRutRef,
    qDireccionRef,
    qGiroRef,
    qCuponRef,
  });
  // Empezó a contratar el plan en la web y nunca llegó a tener ficha.
  const planAMedias = usePlanAMedias(plate, true);
  const precioAMedias = planAMedias?.plan === PLAN_X3 ? r.precioPlanX3Web : r.precioPlanWeb;

  return (
    <div className="result-card notfound">
      <div className="result-head">
        <h3>Patente no registrada</h3>
        <span className="status-pill bad">{plate.toUpperCase()}</span>
      </div>
      {planAMedias && precioAMedias > 0 && (
        <AvisoPlanAMedias
          aMedias={planAMedias}
          patente={plate}
          precio={{ primerCobro: precioAMedias, mensual: precioAMedias }}
          perfilId={r.perfilId}
        />
      )}
      {r.err && <div className="err" style={{ marginBottom: 10 }}>{r.err}</div>}
      <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13 }}>
        Este vehículo no tiene un plan activo. Elige el tipo de lavado:
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 8, marginBottom: 14, flexWrap: "wrap" }}>
        <button
          className={r.tipoLavado === "plan" ? "btn" : "btn secondary"}
          style={{ marginTop: 0, flex: "1 1 160px" }}
          onClick={() => r.setTipoLavado("plan")}
        >
          Plan X5 o X3 (pago por la web)
        </button>
        <button
          className={r.tipoLavado === "unico" ? "btn" : "btn secondary"}
          style={{ marginTop: 0, flex: "1 1 160px" }}
          onClick={() => r.setTipoLavado("unico")}
        >
          Lavado Full Túnel ({fmtCLP(r.precioConDescuento ?? r.precioBaseLavado)})
        </button>
        {r.precioSoloTunel > 0 && (
          <button
            className={r.tipoLavado === "soloTunel" ? "btn" : "btn secondary"}
            style={{ marginTop: 0, flex: "1 1 160px" }}
            onClick={() => r.setTipoLavado("soloTunel")}
          >
            Solo túnel, sin aspirado ({fmtCLP(r.precioSoloTunelConDescuento ?? r.precioSoloTunel)})
          </button>
        )}
        {r.precioSoloAspirado > 0 && (
          <button
            className={r.tipoLavado === "aspirado" ? "btn" : "btn secondary"}
            style={{ marginTop: 0, flex: "1 1 160px" }}
            onClick={() => r.setTipoLavado("aspirado")}
          >
            Solo aspirado autoservicio ({fmtCLP(r.precioSoloAspirado)})
          </button>
        )}
        {r.precioPromo2 > 0 && (
          <button
            className={r.tipoLavado === "promo2" ? "btn" : "btn secondary"}
            style={{ marginTop: 0, flex: "1 1 160px" }}
            onClick={() => r.setTipoLavado("promo2")}
          >
            Promo 2 lavados ({fmtCLP(r.precioPromo2)})
          </button>
        )}
        {r.precioPromo5 > 0 && (
          <button
            className={r.tipoLavado === "promo5" ? "btn" : "btn secondary"}
            style={{ marginTop: 0, flex: "1 1 160px" }}
            onClick={() => r.setTipoLavado("promo5")}
          >
            Promo 4 lavados ({fmtCLP(r.precioPromo5)})
          </button>
        )}
      </div>
      {r.tipoLavado === "plan" ? (
        <>
          <QrPlanConTarjeta
            patente={plate}
            precio={{ primerCobro: r.precioPlanWeb, mensual: r.precioPlanWeb }}
            perfilId={r.perfilId}
          />
          {r.precioPlanX3Web > 0 && (
            <div style={{ marginTop: 12 }}>
              <QrPlanConTarjeta
                patente={plate}
                precio={{ primerCobro: r.precioPlanX3Web, mensual: r.precioPlanX3Web }}
                perfilId={r.perfilId}
                plan={PLAN_X3}
              />
            </div>
          )}
          <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => patchUi({ operResult: null })}>
            Cerrar
          </button>
        </>
      ) : (
        <>
          {r.tipoLavado === "aspirado" && (
            <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13, marginBottom: 14 }}>
              Solo la zona de aspirado autoservicio, sin pasar por el túnel: no registra ingreso. Los códigos de
              descuento no aplican.
            </div>
          )}
          {r.tipoLavado === "promo2" && (
            <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13, marginBottom: 14 }}>
              2 lavados Full Túnel para esta patente, válidos 30 días: pasa ahora con el primero y el segundo queda como
              ticket en su ficha — la próxima vez basta con leer la patente.
            </div>
          )}
          {r.tipoLavado === "promo5" && (
            <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13, marginBottom: 14 }}>
              4 lavados Full Túnel para esta patente, válidos 30 días y sin plan: pasa ahora con el primero y los otros 3
              quedan como tickets en su ficha — la próxima vez basta con leer la patente.
            </div>
          )}
          <div className="quick-form" style={{ marginBottom: r.cuponPrevio ? 4 : 14, marginTop: 0 }}>
            <div>
              <label>Código de descuento (opcional)</label>
              <input
                ref={qCuponRef}
                placeholder="Ej: AB12CD"
                defaultValue={codigoDescuento || ""}
                onChange={(e) => r.setCodigoInput(e.target.value)}
                style={{ textTransform: "uppercase" }}
              />
            </div>
          </div>
          {r.cuponPrevio && (
            <div className="hint" style={{ textAlign: "left", color: "var(--green)", fontSize: 13, marginBottom: 14 }}>
              Beneficio: {beneficioCupon(r.cuponPrevio)}.
              Lavado Full Túnel queda en {fmtCLP(r.precioConDescuento!)} (antes {fmtCLP(r.precioBaseLavado)}).
              {r.precioSoloTunel > 0 &&
                (r.precioSoloTunelConDescuento !== null
                  ? ` Solo túnel queda en ${fmtCLP(r.precioSoloTunelConDescuento)} (antes ${fmtCLP(r.precioSoloTunel)}).`
                  : " No aplica al Solo túnel.")}
            </div>
          )}
          <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13, marginTop: 14 }}>
            Registra un cliente rápido. Los campos con * son obligatorios.
          </div>
          <div className="quick-form">
            <div>
              <label>Nombre *</label>
              <input ref={qNombreRef} placeholder="Nombre del cliente" />
            </div>
            <div>
              <label>Teléfono *</label>
              <input ref={qTelefonoRef} defaultValue="+569" placeholder="+569 -1111 1111" onBlur={r.onTelefonoBlur} />
            </div>
            <div>
              <label>Correo electrónico</label>
              <input ref={qEmailRef} type="email" placeholder="correo@ejemplo.com" disabled={r.sinCorreo} />
              <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, fontWeight: 400 }}>
                <input type="checkbox" checked={r.sinCorreo} onChange={(e) => r.setSinCorreo(e.target.checked)} style={{ width: "auto" }} />
                El cliente no quiere dar correo
              </label>
            </div>
            <div>
              <label>Vehículo (Marca y Modelo)</label>
              <input ref={qVehiculoRef} placeholder="Ej: Toyota Yaris" />
            </div>
            <div>
              <label>Tipo de documento</label>
              <Desplegable value={r.tipoDoc} onChange={(e) => r.setTipoDoc(e.target.value as "Boleta" | "Factura")}>
                <option value="Boleta">Boleta</option>
                <option value="Factura">Factura</option>
              </Desplegable>
            </div>
            {r.tipoDoc === "Factura" && (
              <div>
                <div style={{ marginBottom: 10 }}>
                  <label>RUT</label>
                  <input ref={qRutRef} placeholder="12.345.678-9" onBlur={r.onRutBlur} />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label>Razón Social</label>
                  <input ref={qRazonSocialRef} />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label>Dirección</label>
                  <input ref={qDireccionRef} />
                </div>
                <div>
                  <label>Giro</label>
                  <input ref={qGiroRef} />
                </div>
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
            <button className="btn" style={{ marginTop: 0, flex: "2 1 200px" }} onClick={r.quickAdd} disabled={guardando}>
              {guardando ? "Guardando…" : "Registrar cliente"}
            </button>
            <button className="btn ghost" style={{ marginTop: 0, flex: "1 1 120px" }} onClick={() => patchUi({ operResult: null })}>
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
  );
}
