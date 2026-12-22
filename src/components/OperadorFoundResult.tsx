"use client";

import { useRef, useState } from "react";
import {
  esNombreVacio,
  fmtFecha,
  fmtHora,
  fmtTelefono,
  fmtVencimiento,
  isValidTelefono,
  mensajeBloqueoReingreso,
  mensajeSinPases,
  planVigente,
  pasesIncluidos,
  plateEstadoCls,
  DIAS_VENTANA_NIVEL,
  PLAN_X3,
} from "@/lib/helpers";
import type { Cliente, Ingreso } from "@/types";
import { DetailList, DetailRow } from "@/components/DetailList";
import NivelBadge from "@/components/NivelBadge";
import { useOperadorFoundResult } from "@/components/operador/useOperadorFoundResult";
import OperadorFoundOfertas, { AvisoPasaAX5 } from "@/components/operador/OperadorFoundOfertas";
import AvisoPlanAMedias from "@/components/operador/AvisoPlanAMedias";
import { usePlanAMedias } from "@/components/operador/usePlanAMedias";
import AvisoContactoCliente from "@/components/operador/AvisoContactoCliente";
import CambiosContactoCliente from "@/components/CambiosContactoCliente";
import { useAppData } from "@/context/AppContext";

type CampoEditable = "nombre" | "telefono" | "email";

export default function OperadorFoundResult({
  cliente,
  clearPlate,
  codigoDescuento,
}: {
  cliente: Cliente;
  clearPlate: () => void;
  codigoDescuento?: string;
}) {
  const { data, guardando } = useAppData();
  const nombreRef = useRef<HTMLInputElement>(null);
  const vehiculoRef = useRef<HTMLInputElement>(null);
  const telefonoRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const r = useOperadorFoundResult(cliente, clearPlate, { nombreRef, vehiculoRef, telefonoRef, emailRef }, codigoDescuento);
  const { c } = r;
  // Quiso el plan y quedó a medio camino: solo al que hoy no tiene plan.
  const aMedias = usePlanAMedias(c.patente, !r.planVigente && !c.nonGrato);
  const precioAMedias = aMedias?.plan === PLAN_X3 ? r.precioX3 : r.precioQrTarjeta;
  const planAMedias = precioAMedias && precioAMedias.primerCobro > 0 ? aMedias : null;
  // Nombre, teléfono o correo ya guardados que el operador está corrigiendo
  // (botón "Editar"). Va atado al id para que buscar otra patente no deje
  // abierto el campo en la ficha siguiente.
  const [edicion, setEdicion] = useState<{ id: string; campo: CampoEditable } | null>(null);
  const editando = edicion?.id === c.id ? edicion.campo : null;
  const editar = (campo: CampoEditable) => setEdicion({ id: c.id, campo });
  const guardarEdicion = (guardar: () => Promise<boolean>) => async () => {
    if (await guardar()) setEdicion(null);
  };
  const botonesEdicion = (guardar: () => Promise<boolean>, conValor: boolean) => (
    <>
      <button className="icon-btn" style={{ whiteSpace: "nowrap" }} onClick={guardarEdicion(guardar)}>
        Guardar
      </button>
      {conValor && (
        <button className="icon-btn" style={{ whiteSpace: "nowrap" }} onClick={() => setEdicion(null)}>
          Cancelar
        </button>
      )}
    </>
  );
  const botonEditar = (campo: CampoEditable) => (
    <button className="icon-btn" style={{ whiteSpace: "nowrap", fontSize: 12 }} onClick={() => editar(campo)}>
      Editar
    </button>
  );
  const telefonoValido = !!c.telefono && isValidTelefono(c.telefono);

  // Cliente non grato (ver nonGrato en @/db/schema/clientes): ni ofertas ni
  // botones de ingreso o cobro, solo el aviso.
  if (c.nonGrato) {
    return (
      <div className="result-card found">
        <div className="result-head">
          <h3>{esNombreVacio(c.nombre) ? c.patente : c.nombre}</h3>
          <span className="status-pill bad">Non grato</span>
        </div>
        <div className="err" style={{ marginTop: 12, fontSize: 16 }}>
          Cliente non grato: no puede pasar. No se le da ingreso ni se le cobra ningún lavado.
        </div>
        <DetailList className="mt-3">
          <DetailRow label="Patente" value={c.patente} valueClassName="plate-tag" />
        </DetailList>
      </div>
    );
  }

  return (
    <>
      {r.registroIncompleto && (
        <div className="err" style={{ marginBottom: 10 }}>
          Registro de Cliente Incompleto: completa los datos faltantes arriba y presiona la opción de ingreso o plan
          que corresponda — se guardarán automáticamente
        </div>
      )}
      {/* Cliente plan (dic-2026): que el operador lo vea antes que nada; abajo
          no se le ofrece nada más (ver OperadorFoundOfertas). */}
      {r.planVigente && (
        <div
          style={{
            marginBottom: 10,
            padding: "12px 14px",
            borderRadius: 10,
            border: "1px solid rgba(61, 214, 140, 0.45)",
            background: "rgba(61, 214, 140, 0.12)",
            color: "var(--green)",
            fontWeight: 800,
            fontSize: 20,
            letterSpacing: 0.5,
            textAlign: "center",
          }}
        >
          CLIENTE PLAN
          <div style={{ fontSize: 13, fontWeight: 600, opacity: 0.85 }}>
            {planVigente(c) || "Plan"}
            {c.vencimiento ? ` · válido hasta el ${fmtVencimiento(c.vencimiento)} (incluido)` : ""}
          </div>
        </div>
      )}
      {planAMedias && precioAMedias && (
        <AvisoPlanAMedias
          aMedias={planAMedias}
          patente={c.patente}
          precio={precioAMedias}
          perfilId={r.perfilId}
          aviso={planAMedias.plan === PLAN_X3 ? undefined : <AvisoPasaAX5 plan={c.plan} precioAdicional={r.precioAdicional} />}
        />
      )}
      <AvisoContactoCliente cliente={c} onActualizado={r.updateResult} />
      <OperadorFoundOfertas {...r} planAMedias={planAMedias} />
      {r.guardarErr && <div className="err" style={{ marginBottom: 10 }}>{r.guardarErr}</div>}
      <div className="result-card found">
        <div className="result-head">
          {!esNombreVacio(c.nombre) && editando !== "nombre" ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flex: 1, marginRight: 10 }}>
              <h3>{c.nombre}</h3>
              <NivelBadge id={r.nivel.nivel.id} nombre={r.nivel.nivel.nombre} chico />
              {botonEditar("nombre")}
            </div>
          ) : (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flex: 1, marginRight: 10 }}>
              <input
                ref={nombreRef}
                defaultValue={esNombreVacio(c.nombre) ? "" : c.nombre}
                autoFocus={editando === "nombre"}
                placeholder="Nombre del cliente"
                style={{
                  flex: 1,
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                  color: "var(--white)",
                  padding: "8px 10px",
                  borderRadius: 8,
                  fontSize: 15,
                }}
              />
              {botonesEdicion(r.guardarNombre, !esNombreVacio(c.nombre))}
            </div>
          )}
          <span className={`status-pill ${r.st.cls}`}>{r.planVigente ? r.st.label : "Sin plan"}</span>
        </div>
        <DetailList className="mt-3">
          <DetailRow label="Patente" value={c.patente} valueClassName={`plate-tag ${plateEstadoCls(c)}`} />
          <DetailRow
            label="Vehículo"
            value={
              c.vehiculo ? (
                c.vehiculo
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    ref={vehiculoRef}
                    placeholder="Ej: Toyota Yaris"
                    style={{
                      background: "var(--bg)",
                      border: "1px solid var(--border)",
                      color: "var(--white)",
                      padding: "6px 8px",
                      borderRadius: 6,
                      fontSize: 13,
                      width: 140,
                    }}
                  />
                  <button className="icon-btn" style={{ whiteSpace: "nowrap" }} onClick={r.guardarVehiculo}>
                    Guardar
                  </button>
                </div>
              )
            }
          />
          {/* planVigente y no c.plan: al que renovó anticipado le queda el X5
              guardado, pero hasta que termine el mes que ya tenía comprado
              sigue sin tope — es lo que tiene que leer el operador. */}
          {/* Plan vencido = sin plan: no se muestra el plan que tuvo ni sus
              lavados del período (decía "1 de 5" a un vencido, dic-2026). */}
          <DetailRow label="Plan" value={r.planVigente ? planVigente(c) || "-" : "Sin plan"} />
          {r.planVigente ? (
            <DetailRow label="Válido hasta (incluido)" value={c.vencimiento ? fmtVencimiento(c.vencimiento) : "-"} />
          ) : (
            c.vencimiento && <DetailRow label="Su plan venció el" value={fmtVencimiento(c.vencimiento)} />
          )}
          <DetailRow label="Visitas totales" value={c.visitas || 0} />
          <DetailRow
            label="Nivel"
            value={
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <NivelBadge id={r.nivel.nivel.id} nombre={r.nivel.nivel.nombre} chico />
                <span style={{ fontSize: 12, opacity: 0.75 }}>
                  {r.nivel.pasadas === 1 ? "1 lavado" : `${r.nivel.pasadas} lavados`} en {DIAS_VENTANA_NIVEL} días{r.patentesCuenta > 1 ? ` entre sus ${r.patentesCuenta} patentes` : ""}
                  {r.nivel.siguiente ? ` · ${r.nivel.faltaParaSubir === 1 ? "falta" : "faltan"} ${r.nivel.faltaParaSubir} para ${r.nivel.siguiente.nombre}` : ""}
                </span>
              </span>
            }
          />
          {/* Solo para planes con tope (X5): el ilimitado viejo no tiene qué contar. */}
          {r.planVigente && r.pasesQueQuedan !== null && (
            <DetailRow
              label="Lavado del período"
              value={
                r.pasesQueQuedan > 0
                  ? `Va por el N°${r.visitasPeriodo + 1} de ${pasesIncluidos(planVigente(c))} (quedan ${r.pasesQueQuedan})`
                  : `Ya usó los ${pasesIncluidos(planVigente(c))} del período`
              }
            />
          )}
          <DetailRow
            // Vacío también cuando el número no tenía WhatsApp (ver
            // vaciarTelefonoSinWhatsapp): si el cliente repite el mismo, se
            // vuelve a vaciar solo.
            label={telefonoValido ? "Teléfono" : "Teléfono (pida un celular con WhatsApp)"}
            value={
              telefonoValido && editando !== "telefono" ? (
                <div className="flex items-center gap-1.5">
                  {fmtTelefono(c.telefono)}
                  {botonEditar("telefono")}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    ref={telefonoRef}
                    defaultValue={telefonoValido ? fmtTelefono(c.telefono) : c.telefono || "+569"}
                    autoFocus={editando === "telefono"}
                    placeholder="+569 -1111 1111"
                    onBlur={r.onTelefonoBlur}
                    style={{
                      background: "var(--bg)",
                      border: "1px solid var(--border)",
                      color: "var(--white)",
                      padding: "6px 8px",
                      borderRadius: 6,
                      fontSize: 13,
                      width: 140,
                    }}
                  />
                  {botonesEdicion(r.guardarTelefono, telefonoValido)}
                </div>
              )
            }
          />
          <DetailRow
            label="Correo electrónico"
            value={
              c.email && editando !== "email" ? (
                <div className="flex items-center gap-1.5">
                  {c.email}
                  {botonEditar("email")}
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    ref={emailRef}
                    type="email"
                    defaultValue={c.email || ""}
                    autoFocus={editando === "email"}
                    placeholder="correo@ejemplo.com"
                    style={{
                      background: "var(--bg)",
                      border: "1px solid var(--border)",
                      color: "var(--white)",
                      padding: "6px 8px",
                      borderRadius: 6,
                      fontSize: 13,
                      width: 140,
                    }}
                  />
                  {botonesEdicion(r.guardarEmail, !!c.email)}
                </div>
              )
            }
          />
        </DetailList>
        <CambiosContactoCliente cliente={c} limite={3} className="mt-3" />
        {/* Las opciones de cobro (lavado, plan, QR) están todas en la lista
            numerada de arriba (OperadorFoundOfertas); acá solo el porqué. */}
        {r.planVigente && r.estadoIngreso === "sin_pases" ? (
          <div className="hint" style={{ textAlign: "left", color: "var(--gray)", marginTop: 16 }}>
            {mensajeSinPases(c)} Para que ingrese igual, usa la opción de lavado de arriba.
          </div>
        ) : r.planVigente && r.estadoIngreso === "bloqueado" ? (
          <div className="hint" style={{ textAlign: "left", color: "var(--gray)", marginTop: 16 }}>
            {mensajeBloqueoReingreso(data.ingresos, c.id, r.horasBloqueoReingreso)} Para que ingrese igual, usa la
            opción de lavado de arriba.
          </div>
        ) : r.planVigente ? (
          <button className="btn" style={{ marginTop: 16 }} onClick={r.registrar} disabled={guardando}>
            {guardando ? "Guardando…" : "Registrar ingreso"}
          </button>
        ) : (
          <div className="hint" style={{ textAlign: "left", color: "var(--gray)", marginTop: 16 }}>
            Este cliente no tiene un plan vigente. Elige una de las opciones de arriba.
          </div>
        )}
        {r.planVigente && <HistorialLavados ingresos={r.ingresosCliente} />}
      </div>
    </>
  );
}

const LAVADOS_A_LA_VISTA = 10;

/** Cómo entró cada vez, en palabras del mesón. */
function tipoIngreso(i: Ingreso): string {
  if (i.esGarantia) return "Garantía";
  if (i.glosa) return i.glosa;
  if (i.viaCupon) return "Ticket / código";
  return i.planEstadoAlIngreso === "bad" ? "Lavado sin plan" : "Con plan";
}

// Historial de lavados del cliente plan: los más recientes primero, los
// últimos 10 a la vista y el resto tras "Ver todos".
function HistorialLavados({ ingresos }: { ingresos: Ingreso[] }) {
  const [todos, setTodos] = useState(false);
  const ordenados = [...ingresos].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const visibles = todos ? ordenados : ordenados.slice(0, LAVADOS_A_LA_VISTA);
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Historial de lavados ({ordenados.length})</div>
      {ordenados.length === 0 ? (
        <div className="hint" style={{ textAlign: "left", color: "var(--gray)" }}>
          Todavía no tiene lavados registrados.
        </div>
      ) : (
        <DetailList>
          {visibles.map((i) => (
            <DetailRow key={i.id} label={`${fmtFecha(i.fecha)} · ${fmtHora(i.fecha)}`} value={tipoIngreso(i)} />
          ))}
        </DetailList>
      )}
      {ordenados.length > LAVADOS_A_LA_VISTA && (
        <button className="icon-btn" style={{ marginTop: 8 }} onClick={() => setTodos(!todos)}>
          {todos ? "Ver menos" : `Ver todos (${ordenados.length})`}
        </button>
      )}
    </div>
  );
}
