"use client";

import { useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import { LAVADO_EXTRA_PLAN_TIPO, PLANES, TIPOS_VENTA_PLAN, uid } from "@/lib/helpers";
import type { AccionReglaWhatsapp, CanalReglaWhatsapp, ReglaWhatsapp, TipoEventoReglaWhatsapp } from "@/types";
import { BadgeAprobadoMeta } from "./BadgeAprobadoMeta";
import Desplegable from "@/components/ui/desplegable";

// Mismo selector que ReglasCorreoTab, misma razón: sale de TIPOS_VENTA_PLAN
// para que un canal de cobro nuevo no quede sin poder disparar reglas.
// "Lavado único" se agrega aparte porque no es una venta de plan. "Alta
// Oneclick" no es un tipo de venta real: es el primer cobro Oneclick de una
// patente (ver tipoParaReglas en @/lib/whatsapp/reglas/disparadores).
const TIPOS_VENTA_CONOCIDOS = ["Lavado único", LAVADO_EXTRA_PLAN_TIPO, "Alta Oneclick", ...TIPOS_VENTA_PLAN];

const NOMBRE_CANAL: Record<CanalReglaWhatsapp, string> = { whatsapp: "WhatsApp", sms: "SMS", correo: "Correo", push: "Notificación de la app" };

// Eventos que se configuran con un número de días (condicionDiasAntesVencimiento).
const CON_DIAS: TipoEventoReglaWhatsapp[] = ["plan_proximo_vencer", "ticket_por_vencer", "sin_visita", "cupon_por_vencer", "cerca_local"];

function resumenCondicion(r: ReglaWhatsapp): string {
  if (r.tipoEvento === "venta_creada") {
    const tipo = r.condicionTipoVenta || "cualquier tipo de venta";
    const planes = r.condicionPlanes?.length ? ` (plan: ${r.condicionPlanes.join(", ")})` : "";
    const espera = [r.delayDias ? `${r.delayDias} día(s)` : "", r.delayMinutos ? `${r.delayMinutos} min` : ""].filter(Boolean).join(" y ");
    const delay = espera ? `, ${espera} después` : ", de inmediato";
    const sinCupon = r.condicionExcluirConCupon ? ", salvo que la venta haya usado un cupón" : "";
    const soloUpgrade = r.condicionSoloSiUpgradeDisponible ? ", solo si al llegar la hora el upgrade sigue disponible" : "";
    return `Al vender "${tipo}"${planes}${delay}${sinCupon}${soloUpgrade}`;
  }
  if (r.tipoEvento === "cobro_fallido") {
    const planes = r.condicionPlanes?.length ? ` del plan ${r.condicionPlanes.join(", ")}` : "";
    return `Al fallar un cobro automático (Oneclick)${planes}`;
  }
  if (r.tipoEvento === "ingreso_plan_registrado") {
    const planes = r.condicionPlanes?.length ? ` del plan ${r.condicionPlanes.join(", ")}` : "";
    return `Al registrar el ingreso de un cliente con plan vigente${planes}`;
  }
  if (r.tipoEvento === "primer_ingreso_mes") {
    const planes = r.condicionPlanes?.length ? ` del plan ${r.condicionPlanes.join(", ")}` : "";
    return `En el primer ingreso del mes de un cliente con plan vigente${planes}`;
  }
  if (r.tipoEvento === "cambio_patente") {
    const planes = r.condicionPlanes?.length ? ` del plan ${r.condicionPlanes.join(", ")}` : "";
    return `Al aplicarse un cambio de patente${planes}`;
  }
  if (r.tipoEvento === "ticket_por_vencer") {
    return `${r.condicionDiasAntesVencimiento ?? 0} día(s) antes de que venza el ticket de la promo de reactivación`;
  }
  if (r.tipoEvento === "ingreso_ticket") return "Al ingresar canjeando un ticket de pack (Promo 2/4 Lavados)";
  if (r.tipoEvento === "ultimo_ticket_pack") return "Al gastar el último ticket de un pack (ofrece la Promo 5 Tickets VIP)";
  if (r.tipoEvento === "pack_vencido") return "Se le vencieron tickets de un pack sin usar (ofrece la recompra del mesón)";
  if (r.tipoEvento === "pack_extendido") return "Se le vencían tickets de un pack sin usar y se los extendimos 2 días (sale a la mañana siguiente)";
  if (r.tipoEvento === "sin_visita") return `Cliente sin plan vigente que lleva ${r.condicionDiasAntesVencimiento ?? 0} día(s) sin venir`;
  if (r.tipoEvento === "plan_vencido_dias") return `Plan vencido hace ${r.condicionDiasAntesVencimiento ?? 0} día(s), sin cobro automático`;
  if (r.tipoEvento === "cobro_rechazado_recordatorio") {
    return `Cobro automático rechazado hace ${r.condicionDiasAntesVencimiento ?? 0} día(s) y sin pagar`;
  }
  if (r.tipoEvento === "inscripcion_pendiente") {
    return `Inscripción de tarjeta a medias hace ${r.condicionDiasAntesVencimiento ?? 0} hora(s) (una vez por patente)`;
  }
  if (r.tipoEvento === "fin_pack_x3") {
    return "Sin plan que terminó su pack y no recompró en 48 h: oferta del Plan X3";
  }
  if (r.tipoEvento === "habitual_sin_plan") {
    return "Sin plan que vino 2+ días en 30 días: oferta del Plan X3 (una vez por cliente)";
  }
  if (r.tipoEvento === "cerca_local") {
    return `Cliente con la app pasa cerca del local, sin plan vigente y ${r.condicionDiasAntesVencimiento ?? 0}+ día(s) sin venir (una vez por ausencia, en horario de atención)`;
  }
  if (r.tipoEvento === "cupon_por_vencer") {
    return `${r.condicionDiasAntesVencimiento ?? 0} día(s) antes de que venza el descuento por días sin venir`;
  }
  const planes = r.condicionPlanes?.length ? ` del plan ${r.condicionPlanes.join(", ")}` : "";
  return `${r.condicionDiasAntesVencimiento ?? 0} día(s) antes del vencimiento${planes}`;
}

function ReglaRow({ regla, puedeBorrar }: { regla: ReglaWhatsapp; puedeBorrar: boolean }) {
  const { data, commit } = useApp();
  const plantilla = data.plantillasWhatsapp.find((p) => p.id === regla.plantillaWhatsappId);

  const toggleActiva = () => {
    commit({ reglasWhatsapp: data.reglasWhatsapp.map((r) => (r.id === regla.id ? { ...r, activa: !r.activa } : r)) });
  };

  const toggleExcluirConCupon = () => {
    commit({
      reglasWhatsapp: data.reglasWhatsapp.map((r) =>
        r.id === regla.id ? { ...r, condicionExcluirConCupon: !r.condicionExcluirConCupon } : r
      ),
    });
  };

  const toggleSoloSiUpgradeDisponible = () => {
    commit({
      reglasWhatsapp: data.reglasWhatsapp.map((r) =>
        r.id === regla.id ? { ...r, condicionSoloSiUpgradeDisponible: !r.condicionSoloSiUpgradeDisponible } : r
      ),
    });
  };

  const borrar = () => {
    commit({ reglasWhatsapp: data.reglasWhatsapp.filter((r) => r.id !== regla.id) });
  };

  return (
    <div className="vehicle-card" style={{ opacity: regla.activa ? 1 : 0.6, marginBottom: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        {regla.nombre} · {NOMBRE_CANAL[regla.canal]}
      </div>
      <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13, marginBottom: 4 }}>
        {resumenCondicion(regla)}
      </div>
      <div className="hint" style={{ textAlign: "left", fontSize: 13, marginBottom: 8, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <span>
          {regla.accion === "cupon_descuento"
            ? `Genera descuento: ${regla.cuponEsPorcentaje ? `${regla.cuponValor}%` : `$${regla.cuponValor}`}, válido ${regla.cuponValidezDias} día(s)`
            : regla.accion === "cupon_regalo"
              ? `Genera código de referido: ${regla.cuponEsPorcentaje ? `${regla.cuponValor}%` : `$${regla.cuponValor}`}, válido ${regla.cuponValidezDias} día(s)`
              : regla.accion === "cupon_abierto"
                ? `Genera código abierto (cualquier patente): ${regla.cuponEsPorcentaje ? `${regla.cuponValor}%` : `$${regla.cuponValor}`}, válido ${regla.cuponValidezDias} día(s)`
                : "Solo manda el mensaje (sin descuento)"}
          {" · Plantilla: "}
          {plantilla?.nombre || "(eliminada)"}
        </span>
        {plantilla && regla.canal === "whatsapp" && <BadgeAprobadoMeta aprobado={plantilla.metaAprobado} />}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="icon-btn" onClick={toggleActiva}>
          {regla.activa ? "Desactivar" : "Reactivar"}
        </button>
        {regla.tipoEvento === "venta_creada" && (
          <>
            <button className="icon-btn" onClick={toggleExcluirConCupon}>
              {regla.condicionExcluirConCupon ? "Volver a incluir ventas con cupón" : "Excluir ventas con cupón"}
            </button>
            <button className="icon-btn" onClick={toggleSoloSiUpgradeDisponible}>
              {regla.condicionSoloSiUpgradeDisponible ? "Enviar aunque el upgrade ya no esté" : "Enviar solo si el upgrade sigue disponible"}
            </button>
          </>
        )}
        {puedeBorrar && (
          <button className="icon-btn" onClick={borrar}>
            Borrar
          </button>
        )}
      </div>
    </div>
  );
}

export default function ReglasWhatsappTab() {
  const { data, ui, commit } = useApp();
  const [err, setErr] = useState<{ msg: string; ok: boolean } | null>(null);
  const puedeBorrar = ui.perfilActual?.modulos.includes("permisos") || false;

  const nombreRef = useRef<HTMLInputElement>(null);
  const [tipoEvento, setTipoEvento] = useState<TipoEventoReglaWhatsapp>("venta_creada");
  const condicionTipoVentaRef = useRef<HTMLInputElement>(null);
  const [planesElegidos, setPlanesElegidos] = useState<string[]>([]);
  const diasAntesRef = useRef<HTMLInputElement>(null);
  const delayDiasRef = useRef<HTMLInputElement>(null);
  const [excluirConCupon, setExcluirConCupon] = useState(false);
  const [soloSiUpgradeDisponible, setSoloSiUpgradeDisponible] = useState(false);
  const [accion, setAccion] = useState<AccionReglaWhatsapp>("cupon_descuento");
  const [cuponEsPorcentaje, setCuponEsPorcentaje] = useState(false);
  const cuponValorRef = useRef<HTMLInputElement>(null);
  const cuponValidezDiasRef = useRef<HTMLInputElement>(null);
  const [plantillaId, setPlantillaId] = useState("");
  const [canal, setCanal] = useState<CanalReglaWhatsapp>("sms");

  const togglePlan = (plan: string) => {
    setPlanesElegidos((prev) => (prev.includes(plan) ? prev.filter((p) => p !== plan) : [...prev, plan]));
  };

  const agregar = async () => {
    const nombre = nombreRef.current?.value.trim() || "";
    if (!nombre) {
      setErr({ msg: "El nombre de la regla es obligatorio", ok: false });
      return;
    }
    if (!plantillaId) {
      setErr({ msg: "Elige una plantilla", ok: false });
      return;
    }
    const cuponValor = Number(cuponValorRef.current?.value || 0);
    const generaCupon = accion !== "mensaje_simple";
    if (generaCupon && (!cuponValor || cuponValor <= 0)) {
      setErr({ msg: "Ingresa el valor del descuento", ok: false });
      return;
    }

    const nueva: ReglaWhatsapp = {
      id: uid(),
      nombre,
      activa: true,
      tipoEvento,
      condicionTipoVenta: tipoEvento === "venta_creada" ? condicionTipoVentaRef.current?.value.trim() || undefined : undefined,
      condicionPlanes: planesElegidos.length ? planesElegidos : undefined,
      condicionExcluirConCupon: tipoEvento === "venta_creada" ? excluirConCupon : undefined,
      condicionSoloSiUpgradeDisponible: tipoEvento === "venta_creada" ? soloSiUpgradeDisponible : undefined,
      condicionDiasAntesVencimiento:
        CON_DIAS.includes(tipoEvento) ? Number(diasAntesRef.current?.value || 0) : undefined,
      delayDias: tipoEvento === "venta_creada" ? Number(delayDiasRef.current?.value || 0) : 0,
      accion,
      cuponEsPorcentaje: generaCupon ? cuponEsPorcentaje : undefined,
      cuponValor: generaCupon ? cuponValor : undefined,
      cuponValidezDias: generaCupon ? Number(cuponValidezDiasRef.current?.value || 7) : undefined,
      plantillaWhatsappId: plantillaId,
      canal,
      creadoEn: new Date().toISOString(),
      creadoPor: ui.perfilActual?.nombre || undefined,
    };

    const ok = await commit({ reglasWhatsapp: [...data.reglasWhatsapp, nueva] });
    if (!ok) {
      setErr({ msg: "No se pudo guardar (sin conexión). Intenta de nuevo.", ok: false });
      return;
    }
    setErr({ msg: "Regla agregada correctamente", ok: true });
    if (nombreRef.current) nombreRef.current.value = "";
    if (condicionTipoVentaRef.current) condicionTipoVentaRef.current.value = "";
    if (diasAntesRef.current) diasAntesRef.current.value = "";
    if (delayDiasRef.current) delayDiasRef.current.value = "";
    if (cuponValorRef.current) cuponValorRef.current.value = "";
    if (cuponValidezDiasRef.current) cuponValidezDiasRef.current.value = "";
    setPlanesElegidos([]);
    setExcluirConCupon(false);
    setSoloSiUpgradeDisponible(false);
  };

  return (
    <div>
      <div className="modal" style={{ maxWidth: 720, margin: "0 0 20px 0" }}>
        <h3>Nueva regla automática</h3>
        <div className="hint" style={{ textAlign: "left", color: "var(--gray)", fontSize: 13, marginBottom: 14 }}>
          Define cuándo el sistema le escribe a un cliente y por dónde: al registrarse una venta que coincida, o unos
          días antes de que venza su plan. El texto sale de una plantilla de la pestaña &quot;WhatsApp Plantillas&quot;: por SMS
          va en una sola línea con el link de baja al final; por correo, el nombre de la plantilla es el asunto. WhatsApp
          se cobra por mensaje: úsalo solo si de verdad hace falta.
        </div>

        <div className="field" style={{ marginBottom: 10 }}>
          <label>Nombre de la regla</label>
          <input ref={nombreRef} placeholder="Ej: Descuento retorno lavado único" />
        </div>

        <div className="field" style={{ marginBottom: 10 }}>
          <label>Evento que dispara la regla</label>
          <Desplegable value={tipoEvento} onChange={(e) => setTipoEvento(e.target.value as TipoEventoReglaWhatsapp)}>
            <option value="venta_creada">Se registra una venta</option>
            <option value="plan_proximo_vencer">El plan de un cliente está por vencer</option>
            <option value="cobro_fallido">No se pudo cobrar la mensualidad (Oneclick)</option>
            <option value="ingreso_plan_registrado">Se registra el ingreso de un cliente con plan vigente</option>
            <option value="primer_ingreso_mes">Cliente con plan vigente ingresa por primera vez en el mes</option>
            <option value="cambio_patente">Se aplica un cambio de patente</option>
            <option value="ticket_por_vencer">El ticket de la promo de reactivación está por vencer</option>
            <option value="ingreso_ticket">Cliente ingresa canjeando un ticket de pack</option>
            <option value="ultimo_ticket_pack">Cliente gasta el último ticket de un pack</option>
            <option value="sin_visita">Cliente sin plan lleva N días sin venir</option>
            <option value="cupon_por_vencer">El descuento por días sin venir está por vencer</option>
            <option value="pack_vencido">Se le vencieron tickets de un pack sin usar</option>
            <option value="pack_extendido">Se le extendieron 2 días los tickets de un pack que vencían</option>
            <option value="cerca_local">Cliente con la app pasa cerca del local (sin plan, N+ días sin venir)</option>
            <option value="plan_vencido_dias">Plan vencido hace N días (sin cobro automático)</option>
            <option value="cobro_rechazado_recordatorio">Cobro automático rechazado hace N días</option>
            <option value="inscripcion_pendiente">Inscripción de tarjeta a medias hace N horas</option>
            <option value="fin_pack_x3">Sin plan termina su pack y no recompra (oferta Plan X3)</option>
            <option value="habitual_sin_plan">Sin plan viene 2+ días en 30 (oferta Plan X3)</option>
          </Desplegable>
        </div>

        {tipoEvento === "venta_creada" && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div className="field" style={{ flex: 1, minWidth: 200, margin: 0 }}>
              <label>Tipo de venta (vacío = cualquiera; varios separados por |)</label>
              <input ref={condicionTipoVentaRef} placeholder="Ej: Lavado único" list="tipos-venta-reglas" />
              <datalist id="tipos-venta-reglas">
                {TIPOS_VENTA_CONOCIDOS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="field" style={{ width: 160, margin: 0 }}>
              <label>Esperar (días)</label>
              <input ref={delayDiasRef} type="number" min={0} defaultValue={0} />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400, marginTop: 22 }}>
              <input type="checkbox" checked={excluirConCupon} onChange={(e) => setExcluirConCupon(e.target.checked)} />
              No enviar si la venta usó un cupón de descuento
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 400, marginTop: 22 }}>
              <input
                type="checkbox"
                checked={soloSiUpgradeDisponible}
                onChange={(e) => setSoloSiUpgradeDisponible(e.target.checked)}
              />
              Enviar solo si al llegar la hora el upgrade del lavado sigue disponible
            </label>
          </div>
        )}

        {CON_DIAS.includes(tipoEvento) && (
          <div className="field" style={{ marginBottom: 10 }}>
            <label>{tipoEvento === "sin_visita" || tipoEvento === "cerca_local" ? "Días sin venir" : "Días antes del vencimiento"}</label>
            <input ref={diasAntesRef} type="number" min={0} defaultValue={5} />
          </div>
        )}

        {PLANES.length > 1 && (
          <div className="field" style={{ marginBottom: 10 }}>
            <label>Restringir a planes (vacío = todos)</label>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {PLANES.map((p) => (
                <label key={p} style={{ display: "flex", alignItems: "center", gap: 4, fontWeight: 400 }}>
                  <input type="checkbox" checked={planesElegidos.includes(p)} onChange={() => togglePlan(p)} />
                  {p}
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="field" style={{ marginBottom: 10 }}>
          <label>Acción</label>
          <Desplegable value={accion} onChange={(e) => setAccion(e.target.value as AccionReglaWhatsapp)}>
            <option value="cupon_descuento">Generar descuento (reconocido por patente al volver)</option>
            <option value="cupon_regalo">Generar código de referido (para regalar a un amigo; cuando lo usa, premia a este cliente)</option>
            <option value="cupon_abierto">Generar código abierto (lo usa cualquier patente, sin premio)</option>
            <option value="mensaje_simple">Solo enviar el mensaje</option>
          </Desplegable>
        </div>

        {accion !== "mensaje_simple" && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div className="field" style={{ margin: 0 }}>
              <label>Tipo</label>
              <Desplegable value={cuponEsPorcentaje ? "pct" : "monto"} onChange={(e) => setCuponEsPorcentaje(e.target.value === "pct")}>
                <option value="monto">Monto fijo ($)</option>
                <option value="pct">Porcentaje (%)</option>
              </Desplegable>
            </div>
            <div className="field" style={{ width: 140, margin: 0 }}>
              <label>Valor</label>
              <input ref={cuponValorRef} type="number" min={0} placeholder={cuponEsPorcentaje ? "Ej: 20" : "Ej: 4990"} />
            </div>
            <div className="field" style={{ width: 140, margin: 0 }}>
              <label>Válido por (días)</label>
              <input ref={cuponValidezDiasRef} type="number" min={1} defaultValue={7} />
            </div>
          </div>
        )}

        <div className="field" style={{ marginBottom: 10 }}>
          <label>Canal</label>
          <Desplegable value={canal} onChange={(e) => setCanal(e.target.value as CanalReglaWhatsapp)}>
            <option value="sms">SMS</option>
            <option value="correo">Correo</option>
            <option value="whatsapp">WhatsApp (se cobra por mensaje)</option>
            <option value="push">Notificación de la app (título = nombre de la plantilla)</option>
          </Desplegable>
        </div>

        <div className="field" style={{ marginBottom: 10 }}>
          <label>Plantilla a enviar</label>
          <Desplegable value={plantillaId} onChange={(e) => setPlantillaId(e.target.value)}>
            <option value="">Elige una plantilla...</option>
            {data.plantillasWhatsapp
              .filter((p) => p.activo)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
          </Desplegable>
        </div>

        <div className="err" style={{ color: err?.ok ? "var(--green)" : undefined }}>
          {err?.msg || ""}
        </div>
        <button className="btn" onClick={agregar}>
          Agregar regla
        </button>
      </div>

      {data.reglasWhatsapp.length === 0 ? (
        <div className="hint">Todavía no hay reglas configuradas.</div>
      ) : (
        data.reglasWhatsapp.map((r) => <ReglaRow key={r.id} regla={r} puedeBorrar={puedeBorrar} />)
      )}
    </div>
  );
}
