"use client";

import { useEffect, useRef, useState } from "react";
import { fmtCLP, isValidPatente, normPlate } from "@/lib/helpers";
import { hhmmDeMinutos, textoDuracion, type JornadaWeb } from "@/lib/agendaWeb";
import { minutosDesdeMedianoche } from "@/lib/agenda";
import { trackAgendaMeta } from "@/lib/metaPixel";
import { CampoCelular, CELULAR_INICIAL, errorCelular } from "@/components/cliente/pagarForm/CampoCelular";
import BloqueDelDia from "@/components/cliente/BloqueDelDia";
import SelectorVehiculo from "@/components/cliente/SelectorVehiculo";
import { VEHICULO_VACIO, type VehiculoElegido } from "@/lib/vehiculos";
import type { TamanoVehiculo } from "@/types";

type Dia = { fecha: string; horas: string[]; jornada: JornadaWeb | null };
type Agenda = { precio: number; duracion: number; dias: Dia[] };

const etiquetaDia = (fecha: string) =>
  new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const fechaLarga = (fecha: string) => {
  const s = new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const WHATSAPP_DUDAS = (nombre: string) =>
  "https://wa.me/56957969446?text=" + encodeURIComponent(`Hola, tengo una duda sobre el servicio "${nombre}"`);

/**
 * Agenda de un servicio adicional (/servicios/[id]): auto → día → hora →
 * datos → reservada. Sin pago desde el 18-dic-2026 (decisión del usuario): se
 * cobra en el local. Las horas vienen de la misma Agenda del mesón (ver
 * /api/pagos/agenda) y se vuelven a validar al reservar (/api/agenda/reservar).
 */
export default function AgendarServicio({
  servicioId,
  nombreServicio,
  porTamano,
  vehiculoInicial = VEHICULO_VACIO,
  adicional,
}: {
  servicioId: string;
  nombreServicio: string;
  // Precios por tamaño: si el servicio no los tiene, no se pregunta el auto.
  porTamano?: Record<TamanoVehiculo, number>;
  // Auto ya elegido en la portada (?marca=&modelo=): se salta ese paso.
  vehiculoInicial?: VehiculoElegido;
  // Servicio que se puede sumar a la misma hora (ADICIONALES_AGENDA_WEB).
  adicional?: { id: string; nombre: string; precio: number; preciosTamano?: Record<TamanoVehiculo, number> };
}) {
  const [conAdicional, setConAdicional] = useState(false);
  const adicionalId = adicional && conAdicional ? adicional.id : null;
  const nombreCompleto = adicionalId ? `${nombreServicio} + ${adicional!.nombre}` : nombreServicio;
  const [vehiculo, setVehiculo] = useState(vehiculoInicial);
  const tamano = porTamano ? vehiculo.tamano : "m";
  const diasRef = useRef<HTMLHeadingElement>(null);
  const [bajar, setBajar] = useState(!!porTamano && !!vehiculoInicial.tamano);
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [cargando, setCargando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [fecha, setFecha] = useState<string | null>(null);
  // Con su día: si la agenda nueva obliga a cambiar de día, la hora no se
  // traspasa sola al otro (el cliente reservaría un día que no eligió).
  const [elegida, setElegida] = useState<{ fecha: string; hora: string } | null>(null);
  const [patente, setPatente] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState(CELULAR_INICIAL);
  const [err, setErr] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Código por SMS: el servidor lo manda al primer "Agendar" y devuelve un
  // comprobante firmado; el segundo envío lleva comprobante + código.
  const [comprobante, setComprobante] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [reservada, setReservada] = useState<{ fecha: string; hora: string; termina: string | null; precio: number } | null>(null);

  useEffect(() => {
    if (!tamano) return;
    let vigente = true;
    setCargando(true);
    fetch(`/api/pagos/agenda?servicio=${encodeURIComponent(servicioId)}&tamano=${tamano}${adicionalId ? `&adicional=${encodeURIComponent(adicionalId)}` : ""}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!vigente) return;
        if (!res.ok) {
          setErr(data.error || "No pudimos cargar la agenda");
          setAgenda(null);
          return;
        }
        setErr("");
        setAgenda(data);
        // Si el día elegido ya no tiene horas, se vuelve a elegir.
        setFecha((f) => (f && data.dias.some((d: Dia) => d.fecha === f) ? f : (data.dias[0]?.fecha ?? null)));
      })
      .catch(() => {
        if (!vigente) return;
        // Sin la agenda nueva, la anterior tendría otro precio y otra duración.
        setAgenda(null);
        setErr("Sin conexión. Intenta de nuevo.");
      })
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [servicioId, tamano, adicionalId, recarga]);

  // Llegó desde la portada con el auto elegido: baja directo a los días
  // apenas cargan (en el celular la foto y el texto ocupan la primera pantalla).
  useEffect(() => {
    if (!bajar || !agenda) return;
    diasRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setBajar(false);
  }, [bajar, agenda]);

  const dia = agenda?.dias.find((d) => d.fecha === fecha);
  const horaValida = elegida && elegida.fecha === fecha && dia?.horas.includes(elegida.hora) ? elegida.hora : null;
  const termina = horaValida && agenda ? hhmmDeMinutos(minutosDesdeMedianoche(horaValida) + agenda.duracion) : null;

  async function reservar(pedirOtro = false) {
    const p = normPlate(patente);
    if (!tamano || !fecha || !horaValida) return setErr("Elige el día y la hora.");
    if (!isValidPatente(p)) return setErr("Patente inválida. Ej: AB1234 o ABCD12.");
    if (nombre.trim().length < 2) return setErr("Ingresa tu nombre.");
    const errTel = errorCelular(telefono);
    if (errTel) return setErr(errTel);
    const conCodigo = !!comprobante && !pedirOtro;
    if (conCodigo && !/^\d{6}$/.test(codigo.trim())) return setErr("Ingresa el código de 6 dígitos que te llegó por SMS.");
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/agenda/reservar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patente: p,
          telefono,
          nombre: nombre.trim(),
          servicioId,
          ...(adicionalId ? { adicionalId } : {}),
          tamano,
          ...(porTamano ? { marca: vehiculo.marca, modelo: vehiculo.modelo } : {}),
          fecha,
          hora: horaValida,
          ...(conCodigo ? { comprobante, codigo: codigo.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo agendar");
        // Hora tomada por otro: se recarga la agenda para elegir otra.
        if (res.status === 409 && data.error?.startsWith("Esa hora")) {
          setElegida(null);
          setRecarga((n) => n + 1);
        }
        // El código sigue sirviendo si solo se ocupó la hora (vale 10 minutos
        // para ese celular): se pide otro solo si venció.
        if (data.error?.startsWith("El código venció")) setComprobante(null);
        return;
      }
      if (data.codigoEnviado) {
        setComprobante(data.comprobante);
        setCodigo("");
        return;
      }
      trackAgendaMeta(data.citaId);
      setReservada({ fecha, hora: horaValida, termina, precio: data.precio });
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  if (reservada) {
    return (
      <div className="card" style={{ marginTop: 20 }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>¡Tu hora quedó agendada!</h3>
        <p style={{ margin: 0, fontSize: 14.5 }}>
          <strong>{nombreCompleto}</strong>
          <br />
          {fechaLarga(reservada.fecha)} a las {reservada.hora}
          {reservada.termina && <> (listo cerca de las {reservada.termina})</>}
          <br />
          Prieto Norte 71, Temuco
        </p>
        <p style={{ color: "var(--gray)", fontSize: 13.5, marginTop: 12 }}>
          Pagas {fmtCLP(reservada.precio)} en el local. Te mandamos un SMS con los datos y otro el día anterior. Si necesitas cambiarla o
          cancelarla,{" "}
          <a href={WHATSAPP_DUDAS(nombreServicio)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)" }}>
            escríbenos por WhatsApp
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 20 }}>
      {porTamano && (
        <>
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>1. ¿Qué auto tienes?</h3>
          <SelectorVehiculo
            valor={vehiculo}
            precios={porTamano}
            onChange={(v) => {
              setErr("");
              setVehiculo(v);
            }}
          />
        </>
      )}

      {tamano && adicional && (
        <label
          className={`service-btn ${conAdicional ? "selected" : ""}`}
          style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14 }}
        >
          <input
            type="checkbox"
            checked={conAdicional}
            onChange={(e) => setConAdicional(e.target.checked)}
            disabled={enviando}
            style={{ width: 20, height: 20, flex: "0 0 auto", margin: 0, accentColor: "var(--gold)" }}
          />
          <span style={{ flex: 1, fontSize: 14 }}>
            <strong>Agregar {adicional.nombre}</strong>
            <br />
            <span style={{ color: "var(--gray)", fontSize: 13 }}>Deja el chasis negro y protegido contra la corrosión por 6 meses.</span>
          </span>
          <strong style={{ whiteSpace: "nowrap" }}>+ {fmtCLP(adicional.preciosTamano?.[tamano] || adicional.precio)}</strong>
        </label>
      )}

      {tamano && (
        <>
          <h3 ref={diasRef} style={{ margin: "18px 0 10px", fontSize: 15, scrollMarginTop: 80 }}>{porTamano ? "2. " : ""}Elige día y hora</h3>
          {cargando && !agenda ? (
            <p style={{ color: "var(--gray)", fontSize: 14 }}>Cargando horas disponibles…</p>
          ) : agenda && agenda.dias.length === 0 ? (
            <p style={{ color: "var(--gray)", fontSize: 14 }}>
              No quedan horas disponibles en los próximos días.{" "}
              <a href={WHATSAPP_DUDAS(nombreServicio)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)" }}>
                Escríbenos por WhatsApp
              </a>
              .
            </p>
          ) : agenda ? (
            <>
              {/* width 0 + minWidth 100%: la fila se desliza sin ensanchar la columna del hero. */}
              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 6, width: 0, minWidth: "100%" }}>
                {agenda.dias.map((d) => (
                  <button
                    key={d.fecha}
                    type="button"
                    className={`service-btn ${fecha === d.fecha ? "selected" : ""}`}
                    style={{ flex: "0 0 auto", padding: "10px 14px", textAlign: "center", textTransform: "capitalize" }}
                    onClick={() => {
                      setFecha(d.fecha);
                      setElegida(null);
                    }}
                  >
                    {etiquetaDia(d.fecha)}
                  </button>
                ))}
              </div>
              <p style={{ color: "var(--gray)", fontSize: 13.5, margin: "8px 0 0" }}>
                Nos demoramos unas <strong style={{ color: "var(--white)" }}>{textoDuracion(agenda.duracion)}</strong>. Elige a qué hora traes el auto:
              </p>
              {dia?.jornada && (
                <BloqueDelDia
                  jornada={dia.jornada}
                  inicio={horaValida ? minutosDesdeMedianoche(horaValida) : null}
                  duracion={agenda.duracion}
                />
              )}
              {dia && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: 8, marginTop: 10 }}>
                  {dia.horas.map((h) => (
                    <button
                      key={h}
                      type="button"
                      className={`service-btn ${horaValida === h ? "selected" : ""}`}
                      style={{ padding: "10px 0", textAlign: "center", fontWeight: 700 }}
                      onClick={() => setElegida({ fecha: dia.fecha, hora: h })}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              )}
              {elegida && !horaValida && !cargando && (
                <p role="status" style={{ fontSize: 13.5, margin: "10px 0 0" }}>
                  El {fechaLarga(elegida.fecha).toLowerCase()} a las {elegida.hora} no alcanzamos a hacer todo. Elige otra hora.
                </p>
              )}
            </>
          ) : null}
        </>
      )}

      {tamano && horaValida && fecha && agenda && (
        <div className="card" style={{ marginTop: 18 }}>
          <p style={{ margin: 0, fontSize: 14.5 }}>
            <strong>{nombreCompleto}</strong>
            <br />
            {fechaLarga(fecha)}, de {horaValida} a {termina} aprox.
            <br />
            Total: <strong>{fmtCLP(agenda.precio)}</strong>
          </p>
          <div className="field" style={{ marginTop: 14 }}>
            <label>Patente *</label>
            <input
              value={patente}
              onChange={(e) => setPatente(e.target.value.toUpperCase())}
              placeholder="AB1234"
              autoCapitalize="characters"
              maxLength={8}
            />
          </div>
          <div className="field" style={{ marginTop: 14 }}>
            <label>Nombre *</label>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" maxLength={80} />
          </div>
          <CampoCelular
            value={telefono}
            onChange={(v) => {
              setTelefono(v);
              // El código es de ese celular: con otro número hay que pedir uno nuevo.
              setComprobante(null);
            }}
          />
          {comprobante && (
            <div className="field" style={{ marginTop: 14 }}>
              <label>Código del SMS *</label>
              <input
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                maxLength={6}
              />
              <p style={{ color: "var(--gray)", fontSize: 12.5, margin: "6px 0 0" }}>
                Te mandamos un código a tu celular para confirmar la hora.{" "}
                <button
                  type="button"
                  onClick={() => reservar(true)}
                  disabled={enviando}
                  style={{ background: "none", border: 0, padding: 0, color: "var(--gold)", textDecoration: "underline", cursor: "pointer", font: "inherit" }}
                >
                  Mandar otro código
                </button>
              </p>
            </div>
          )}
          {err && (
            <div className="err" role="alert" style={{ marginTop: 12 }}>
              {err}
            </div>
          )}
          <button type="button" className="btn" style={{ marginTop: 16, width: "100%" }} onClick={() => reservar()} disabled={enviando || cargando}>
            {comprobante ? (enviando ? "Confirmando..." : "Confirmar hora") : enviando ? "Enviando código..." : "Agendar hora gratis"}
          </button>
          <p style={{ color: "var(--gray)", fontSize: 12.5, marginTop: 10 }}>
            No pagas nada ahora: pagas {fmtCLP(agenda.precio)} en el local, con boleta o factura. Te mandamos un código por SMS para confirmar.
          </p>
        </div>
      )}
      {err && !(tamano && horaValida) && (
        <div className="err" role="alert" style={{ marginTop: 12 }}>
          {err}
        </div>
      )}
      {tamano && err && !agenda && !cargando && (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => setRecarga((n) => n + 1)}>
          Reintentar
        </button>
      )}
    </div>
  );
}
