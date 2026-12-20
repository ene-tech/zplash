"use client";

import { useState } from "react";
import { fmtCLP, formatTelefono } from "@/lib/helpers";
import { textoDuracion } from "@/lib/agendaWeb";
import { minutosDesdeMedianoche } from "@/lib/agenda";
import { CampoCelular, errorCelular } from "@/components/cliente/pagarForm/CampoCelular";
import BloqueDelDia from "@/components/cliente/BloqueDelDia";
import CalendarioDias from "./CalendarioDias";
import IngresoCliente from "./IngresoCliente";
import type { AgendaServicio } from "./useAgendarServicio";

export const fechaLarga = (fecha: string) => {
  const s = new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function EnlaceWhatsapp({ servicio, children }: { servicio: string; children: string }) {
  return (
    <a
      href={"https://wa.me/56957969446?text=" + encodeURIComponent(`Hola, tengo una duda sobre el servicio "${servicio}"`)}
      target="_blank"
      rel="noopener noreferrer"
      style={{ color: "var(--gold)" }}
    >
      {children}
    </a>
  );
}

/** Lo que usa ElegirDiaHora: también mueve una hora ya agendada (miCuenta/CitasApp). */
type EleccionHora = Pick<AgendaServicio, "cargando" | "dia" | "fecha" | "elegida" | "horaValida" | "elegirDia" | "setElegida"> & {
  agenda: Pick<NonNullable<AgendaServicio["agenda"]>, "duracion" | "dias"> | null;
};

/** Días con horas libres, el día dibujado y sus horas. */
export function ElegirDiaHora({ a, servicio }: { a: EleccionHora; servicio: string }) {
  const { agenda, cargando, dia, elegida, horaValida } = a;
  if (cargando && !agenda) return <p style={{ color: "var(--gray)", fontSize: 14 }}>Cargando horas disponibles…</p>;
  if (!agenda) return null;
  if (agenda.dias.length === 0) {
    return (
      <p style={{ color: "var(--gray)", fontSize: 14 }}>
        No quedan horas disponibles en los próximos días. <EnlaceWhatsapp servicio={servicio}>Escríbenos por WhatsApp</EnlaceWhatsapp>.
      </p>
    );
  }
  return (
    <>
      <CalendarioDias disponibles={agenda.dias.map((d) => d.fecha)} elegido={a.fecha} onElegir={a.elegirDia} />
      <p style={{ color: "var(--gray)", fontSize: 13.5, margin: "8px 0 0" }}>
        Nos demoramos unas <strong style={{ color: "var(--white)" }}>{textoDuracion(agenda.duracion)}</strong>. Elige a qué hora traes el auto:
      </p>
      {dia?.jornada && (
        <BloqueDelDia jornada={dia.jornada} inicio={horaValida ? minutosDesdeMedianoche(horaValida) : null} duracion={agenda.duracion} />
      )}
      {dia && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: 8, marginTop: 10 }}>
          {dia.horas.map((h) => (
            <button
              key={h}
              type="button"
              aria-pressed={horaValida === h}
              className={`service-btn ${horaValida === h ? "selected" : ""}`}
              style={{ padding: "10px 0", textAlign: "center", fontWeight: 700 }}
              onClick={() => a.setElegida({ fecha: dia.fecha, hora: h })}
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
  );
}

const ESTILO_CHIP = { padding: "11px 14px", textAlign: "center", fontWeight: 700 } as const;

/** Autos de la cuenta, o escribir la patente de otro. */
function ElegirPatente({ a }: { a: AgendaServicio }) {
  // El formulario se vuelve a montar al cambiar de día u hora: parte de lo ya escrito.
  const [otra, setOtra] = useState(!!a.patente && !a.autosCuenta.includes(a.patente));
  const campo = (
    <input
      id="agendar-patente"
      value={a.patente}
      onChange={(e) => a.cambiarPatente(e.target.value.toUpperCase())}
      placeholder="AB1234"
      autoCapitalize="characters"
      maxLength={8}
    />
  );
  if (!a.autosCuenta.length) {
    return (
      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="agendar-patente">Patente *</label>
        {campo}
      </div>
    );
  }
  return (
    <div className="field" style={{ marginTop: 14 }}>
      <label htmlFor={otra ? "agendar-patente" : undefined}>¿Qué auto traes? *</label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: otra ? 10 : 0 }}>
        {a.autosCuenta.map((p) => {
          const elegido = !otra && a.patente === p;
          return (
            <button
              key={p}
              type="button"
              aria-pressed={elegido}
              className={`service-btn ${elegido ? "selected" : ""}`}
              style={ESTILO_CHIP}
              onClick={() => {
                setOtra(false);
                a.cambiarPatente(p);
              }}
            >
              {p}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={otra}
          className={`service-btn ${otra ? "selected" : ""}`}
          style={ESTILO_CHIP}
          onClick={() => {
            setOtra(true);
            a.cambiarPatente("");
          }}
        >
          Otro auto
        </button>
      </div>
      {otra && campo}
    </div>
  );
}

/** Resumen de la hora y, según si es cliente o es nuevo, ingreso a la cuenta o
 * datos con código por SMS. En la app, con la cuenta abierta, nada
 * de eso (ver sinDatos y patenteFija). Solo con hora elegida. */
export function DatosReserva({ a, servicio }: { a: AgendaServicio; servicio: string }) {
  const { agenda, fecha, horaValida, enviando, tipo, cuenta } = a;
  const listoParaDatos = tipo === "nuevo" || !!cuenta;
  if (!agenda || !fecha || !horaValida) return null;
  return (
    <>
      <p style={{ margin: 0, fontSize: 14.5 }}>
        <strong>{servicio}</strong>
        <br />
        {fechaLarga(fecha)}, de {horaValida} a {a.termina} aprox.
        <br />
        {a.patenteFija && (
          <>
            Patente: <strong>{a.patenteFija}</strong>
            <br />
          </>
        )}
        Total: <strong>{fmtCLP(agenda.precio)}</strong>
      </p>
      {!a.sinDatos && (
        <div role="group" aria-label="¿Ya eres cliente?" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 16 }}>
          {(
            [
              ["actual", "Ya soy cliente"],
              ["nuevo", "Soy nuevo"],
            ] as const
          ).map(([t, texto]) => (
            <button
              key={t}
              type="button"
              aria-pressed={tipo === t}
              className={`service-btn ${tipo === t ? "selected" : ""}`}
              style={ESTILO_CHIP}
              disabled={enviando}
              onClick={() => a.cambiarTipo(t)}
            >
              {texto}
            </button>
          ))}
        </div>
      )}
      {tipo === "actual" && !cuenta && <IngresoCliente alIngresar={a.alIngresar} />}
      {listoParaDatos && <FormularioDatos a={a} />}
    </>
  );
}

function FormularioDatos({ a }: { a: AgendaServicio }) {
  const { agenda, comprobante, enviando, err, cuenta, tipo } = a;
  if (!agenda) return null;
  // Sin nombre o celular en su ficha no se puede reservar: ese dato sí se pide.
  const pedirNombre = !a.sinDatos || (cuenta?.nombre ?? "").trim().length < 2;
  // El celular también cuando va un código por SMS: tiene que ver a qué número y poder cambiarlo.
  const celularCuenta = formatTelefono(cuenta?.telefono);
  const pedirCelular = !a.sinDatos || !!errorCelular(celularCuenta) || !!comprobante || formatTelefono(a.telefono) !== celularCuenta;
  return (
    <>
      {cuenta && !a.sinDatos && (
        <p style={{ color: "var(--gray)", fontSize: 13.5, margin: "14px 0 0", overflowWrap: "anywhere" }}>
          Reservas con tu cuenta {cuenta.email}
        </p>
      )}
      {!a.patenteFija && <ElegirPatente key={tipo} a={a} />}
      {pedirNombre && (
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="agendar-nombre">Nombre *</label>
          <input id="agendar-nombre" value={a.nombre} onChange={(e) => a.setNombre(e.target.value)} autoComplete="name" maxLength={80} />
        </div>
      )}
      {pedirCelular && <CampoCelular value={a.telefono} onChange={a.cambiarTelefono} />}
      {comprobante && (
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="agendar-codigo">Código del SMS *</label>
          <input
            id="agendar-codigo"
            value={a.codigo}
            onChange={(e) => a.setCodigo(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            maxLength={6}
          />
          <p style={{ color: "var(--gray)", fontSize: 12.5, margin: "6px 0 0" }}>
            Te mandamos un código a tu celular para confirmar la hora.{" "}
            <button
              type="button"
              onClick={() => a.reservar(true)}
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
      <button type="button" className="btn" style={{ marginTop: 16, width: "100%" }} onClick={() => a.reservar()} disabled={enviando || a.cargando}>
        {comprobante ? (enviando ? "Confirmando..." : "Confirmar hora") : enviando ? (a.sinCodigo ? "Agendando..." : "Enviando código...") : "Agendar Hora"}
      </button>
      <p style={{ color: "var(--gray)", fontSize: 12.5, marginTop: 10 }}>
        No pagas nada ahora: pagas {fmtCLP(agenda.precio)} en el local, con boleta o factura.
        {!a.sinCodigo && " Te mandamos un código por SMS para confirmar."}
      </p>
    </>
  );
}

/** Error de la agenda cuando todavía no se ve el formulario de datos. */
export function ErrorAgenda({ a }: { a: AgendaServicio }) {
  if (!a.err || a.horaValida) return null;
  return (
    <>
      <div className="err" role="alert" style={{ marginTop: 12 }}>
        {a.err}
      </div>
      {!a.agenda && !a.cargando && (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={a.recargar}>
          Reintentar
        </button>
      )}
    </>
  );
}

/** Lo que se muestra cuando la hora ya quedó tomada. */
export function DetalleReservada({ reservada }: { reservada: NonNullable<AgendaServicio["reservada"]> }) {
  return (
    <>
      <p style={{ margin: 0, fontSize: 14.5 }}>
        <strong>{reservada.servicio}</strong>
        <br />
        {fechaLarga(reservada.fecha)} a las {reservada.hora}
        {reservada.termina && <> (listo cerca de las {reservada.termina})</>}
        <br />
        Prieto Norte 71, Temuco
      </p>
      <NotaReservada reservada={reservada} />
    </>
  );
}

/** Cómo se paga, qué avisos llegan y cómo cambiar la hora. */
export function NotaReservada({ reservada }: { reservada: NonNullable<AgendaServicio["reservada"]> }) {
  return (
    <p style={{ color: "var(--gray)", fontSize: 13.5, marginTop: 12 }}>
      Pagas {fmtCLP(reservada.precio)} en el local. Te mandamos un SMS con los datos y otro el día anterior. Si necesitas cambiarla o
      cancelarla, <EnlaceWhatsapp servicio={reservada.servicio}>escríbenos por WhatsApp</EnlaceWhatsapp>.
    </p>
  );
}
