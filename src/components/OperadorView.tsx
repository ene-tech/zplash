"use client";

import { useMemo, useRef } from "react";
import { useApp } from "@/context/AppContext";
import { fmtCaducidad, normPlate, todayStr } from "@/lib/helpers";
import Topbar from "@/components/Topbar";
import OperadorResult from "@/components/OperadorResult";
import TodayLog from "@/components/TodayLog";
import ConsultaCodigo from "@/components/operador/ConsultaCodigo";
import { useOperadorScanPanel } from "@/components/operador/useOperadorScanPanel";

export default function OperadorView() {
  const { data, ui, patchUi, logout, loadingHistorial } = useApp();
  const hoy = todayStr();
  // Memo: esta vista se re-renderiza con cada patchUi y con el reloj de 30 s
  // del panel, y recorrer los miles de ingresos cada vez trababa el mesón.
  const ingresosHoy = useMemo(
    () => data.ingresos.filter((i) => new Date(i.fecha).toDateString() === hoy).length,
    [data.ingresos, hoy]
  );
  const plateInputRef = useRef<HTMLInputElement>(null);
  const fotoPatenteRef = useRef<HTMLInputElement>(null);
  const codigoCuponRef = useRef<HTMLInputElement>(null);
  const scan = useOperadorScanPanel({ plateInputRef, codigoCuponRef });

  return (
    <>
      <Topbar
        mode={`Operador · ${ui.perfilActual?.nombre || ""}`}
        onLogout={() => logout({ operResult: null, loginMode: null })}
        onBack={() => patchUi({ view: "hub", operResult: null })}
      />
      <div className="content">
        {loadingHistorial ? (
          // Este panel cobra planes con precio según `cliente.visitas` (ver
          // useOperadorFoundResult) y decide duplicados/garantías mirando
          // ingresos y ventas previos — datos que llegan en la oleada
          // "historial" (ver AppContext). A diferencia de otras vistas, acá
          // no vale la pena mostrar nada hasta que esté completo: un cobro
          // mal calculado por visitas incompletas es peor que unos segundos
          // de espera. Ver diagnóstico de performance 2026-08-10.
          <div className="empty" style={{ marginTop: 40 }}>
            Cargando historial de ingresos y ventas…
          </div>
        ) : (
          <>
            <div className="stat-card" style={{ width: "fit-content", margin: "0 auto 20px", textAlign: "center" }}>
              <div className="num">{ingresosHoy}</div>
              <div className="lbl">Autos ingresados hoy</div>
            </div>
            {scan.turnoCargando ? (
              <div className="empty" style={{ marginTop: 20 }}>
                Revisando quién está en turno…
              </div>
            ) : scan.fueraDeTurno ? (
              <div className="scan-panel">
                <h2>No estás en turno de ingresos</h2>
                <div className="hint">
                  {scan.operadoresEnTurno.length
                    ? `Ahora los ingresos los registra${scan.operadoresEnTurno.length > 1 ? "n" : ""} ${scan.operadoresEnTurno.join(", ")}.`
                    : "Ahora los ingresos los registra Administración o Gerencia."}{" "}
                  Si te toca a ti, pídele a Administración o Gerencia que te habilite.
                </div>
              </div>
            ) : scan.bloqueado ? (
              <div className="scan-panel">
                <h2>Registro fuera de horario</h2>
                <div className="hint">
                  El registro de vehículos está habilitado de {scan.cfg.horarioOperadorSemanaInicio} a{" "}
                  {scan.cfg.horarioOperadorSemanaFin} hrs (lunes a viernes) y de {scan.cfg.horarioOperadorFindeInicio} a{" "}
                  {scan.cfg.horarioOperadorFindeFin} hrs (sábado, domingo y festivos). Contacta a Administración o Gerencia si necesitas
                  registrar un ingreso fuera de este horario.
                </div>
              </div>
            ) : (
              <>
                <div className="scan-panel">
                  <h2>Validar patente</h2>
                  <div className="hint">Ingresa la patente del vehículo para registrar el ingreso</div>
                  <input
                    ref={plateInputRef}
                    className="plate-input"
                    placeholder="AB1234"
                    maxLength={8}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") scan.doValidate();
                    }}
                  />
                  <div className="field" style={{ maxWidth: 340, margin: "10px auto 0" }}>
                    <input
                      ref={codigoCuponRef}
                      className="plate-input"
                      style={{ fontSize: 14 }}
                      placeholder="Código de cupón (opcional)"
                      maxLength={8}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") scan.doValidate();
                      }}
                    />
                  </div>
                  <br />
                  <input
                    ref={fotoPatenteRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: "none" }}
                    onChange={scan.escanearPatente}
                  />
                  <button
                    className="btn ghost"
                    style={{ marginTop: 10 }}
                    disabled={scan.escaneando}
                    onClick={() => fotoPatenteRef.current?.click()}
                  >
                    {scan.escaneando ? "Leyendo patente..." : "📷 Escanear patente"}
                  </button>
                  <div className="hint" style={{ marginTop: 4 }}>
                    Acércate para que la patente ocupe gran parte de la foto
                  </div>
                  <br />
                  {scan.plateErr && <div className="err">{scan.plateErr}</div>}
                  <button className="btn" onClick={scan.doValidate}>
                    Validar
                  </button>
                  <br />
                  <button
                    className="btn ghost"
                    style={{ marginTop: 10 }}
                    onClick={() =>
                      patchUi({
                        modal: {
                          type: "client",
                          data: null,
                          contexto: "operador",
                          patenteInicial: normPlate(plateInputRef.current?.value || ""),
                        },
                      })
                    }
                  >
                    + Agregar vehículo nuevo
                  </button>
                  {scan.cuponErr && (
                    <div className="err" style={{ color: scan.cuponErr.ok ? "var(--green)" : undefined, marginTop: 10 }}>
                      {scan.cuponErr.msg}
                    </div>
                  )}
                  {scan.cuponPendiente && (
                    <div className="quick-form" style={{ maxWidth: 340, margin: "14px auto 0" }}>
                      <div className="hint" style={{ textAlign: "left", marginBottom: 0 }}>
                        {scan.cuponPendiente.disponibles ? (
                          <>
                            {scan.cuponPendiente.patente} puede usar{" "}
                            {scan.cuponPendiente.disponibles === 1 ? "1 ticket" : `${scan.cuponPendiente.disponibles} tickets`} de{" "}
                            {scan.cuponPendiente.cupon.nombreLote}. Se usa el {scan.cuponPendiente.cupon.codigo}, válido hasta el{" "}
                            {fmtCaducidad(scan.cuponPendiente.cupon.fechaCaducidad)} (incluido). Registra al cliente para
                            ingresar — los campos con * son obligatorios.
                          </>
                        ) : (
                          <>
                            Cupón {scan.cuponPendiente.cupon.codigo} · {scan.cuponPendiente.cupon.nombreLote} para{" "}
                            {scan.cuponPendiente.patente}. Registra al cliente para completar el canje — los campos con * son
                            obligatorios.
                          </>
                        )}
                      </div>
                      <div>
                        <label>Nombre *</label>
                        <input
                          value={scan.datosCliente.nombre}
                          onChange={(e) => scan.setDatosCliente({ ...scan.datosCliente, nombre: e.target.value })}
                          placeholder="Nombre del cliente"
                        />
                      </div>
                      <div>
                        <label>Teléfono *</label>
                        <input
                          value={scan.datosCliente.telefono}
                          onChange={(e) => scan.setDatosCliente({ ...scan.datosCliente, telefono: e.target.value })}
                          onBlur={scan.onTelefonoBlur}
                          placeholder="+569 -1111 1111"
                        />
                      </div>
                      <div>
                        <label>Correo electrónico</label>
                        <input
                          type="email"
                          value={scan.datosCliente.email}
                          onChange={(e) => scan.setDatosCliente({ ...scan.datosCliente, email: e.target.value })}
                          placeholder="correo@ejemplo.com"
                        />
                      </div>
                      <div>
                        <label>Vehículo (Marca y Modelo)</label>
                        <input
                          value={scan.datosCliente.vehiculo}
                          onChange={(e) => scan.setDatosCliente({ ...scan.datosCliente, vehiculo: e.target.value })}
                          placeholder="Ej: Toyota Yaris"
                        />
                      </div>
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button className="btn" style={{ marginTop: 0, flex: "2 1 200px" }} onClick={scan.canjearConClienteNuevo}>
                          {scan.cuponPendiente.disponibles ? "Registrar y usar 1 ticket" : "Registrar y canjear cupón"}
                        </button>
                        <button
                          className="btn ghost"
                          style={{ marginTop: 0, flex: "1 1 120px" }}
                          onClick={scan.cancelarCanjePendiente}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {/* Justo debajo de Validar patente, antes de la ficha. */}
                <ConsultaCodigo />
                <OperadorResult clearPlate={scan.clearPlate} codigoDescuento={scan.codigoDescuento} />
              </>
            )}
            {/* Fuera del turno u horario también: consultar no registra nada. */}
            {(scan.turnoCargando || scan.fueraDeTurno || scan.bloqueado) && <ConsultaCodigo />}
            <div className="today-log">
              <h3>ÚLTIMOS 20 INGRESOS</h3>
              <TodayLog />
            </div>
          </>
        )}
      </div>
    </>
  );
}
