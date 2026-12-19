"use client";

import { fmtCLP } from "@/lib/helpers";
import { textoDuracion } from "@/lib/agendaWeb";
import { minutosDesdeMedianoche } from "@/lib/agenda";
import { CampoCelular } from "@/components/cliente/pagarForm/CampoCelular";
import BloqueDelDia from "@/components/cliente/BloqueDelDia";
import type { AgendaServicio } from "./useAgendarServicio";

const etiquetaDia = (fecha: string) =>
  new Date(`${fecha}T12:00:00Z`).toLocaleDateString("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const fechaLarga = (fecha: string) => {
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

/** Días con horas libres, el día dibujado y sus horas. */
export function ElegirDiaHora({ a, servicio }: { a: AgendaServicio; servicio: string }) {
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
      {/* width 0 + minWidth 100%: la fila se desliza sin ensanchar la columna. */}
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 6, width: 0, minWidth: "100%" }}>
        {agenda.dias.map((d) => (
          <button
            key={d.fecha}
            type="button"
            aria-pressed={a.fecha === d.fecha}
            className={`service-btn ${a.fecha === d.fecha ? "selected" : ""}`}
            style={{ flex: "0 0 auto", padding: "10px 14px", textAlign: "center", textTransform: "capitalize" }}
            onClick={() => a.elegirDia(d.fecha)}
          >
            {etiquetaDia(d.fecha)}
          </button>
        ))}
      </div>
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

/** Resumen de la hora, datos del cliente y código por SMS. Solo con hora elegida. */
export function DatosReserva({ a, servicio }: { a: AgendaServicio; servicio: string }) {
  const { agenda, fecha, horaValida, comprobante, enviando, err } = a;
  if (!agenda || !fecha || !horaValida) return null;
  return (
    <>
      <p style={{ margin: 0, fontSize: 14.5 }}>
        <strong>{servicio}</strong>
        <br />
        {fechaLarga(fecha)}, de {horaValida} a {a.termina} aprox.
        <br />
        Total: <strong>{fmtCLP(agenda.precio)}</strong>
      </p>
      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="agendar-patente">Patente *</label>
        <input
          id="agendar-patente"
          value={a.patente}
          onChange={(e) => a.setPatente(e.target.value.toUpperCase())}
          placeholder="AB1234"
          autoCapitalize="characters"
          maxLength={8}
        />
      </div>
      <div className="field" style={{ marginTop: 14 }}>
        <label htmlFor="agendar-nombre">Nombre *</label>
        <input id="agendar-nombre" value={a.nombre} onChange={(e) => a.setNombre(e.target.value)} autoComplete="name" maxLength={80} />
      </div>
      <CampoCelular value={a.telefono} onChange={a.cambiarTelefono} />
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
        {comprobante ? (enviando ? "Confirmando..." : "Confirmar hora") : enviando ? "Enviando código..." : "Agendar hora gratis"}
      </button>
      <p style={{ color: "var(--gray)", fontSize: 12.5, marginTop: 10 }}>
        No pagas nada ahora: pagas {fmtCLP(agenda.precio)} en el local, con boleta o factura. Te mandamos un código por SMS para confirmar.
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
      <p style={{ color: "var(--gray)", fontSize: 13.5, marginTop: 12 }}>
        Pagas {fmtCLP(reservada.precio)} en el local. Te mandamos un SMS con los datos y otro el día anterior. Si necesitas cambiarla o
        cancelarla, <EnlaceWhatsapp servicio={reservada.servicio}>escríbenos por WhatsApp</EnlaceWhatsapp>.
      </p>
    </>
  );
}
