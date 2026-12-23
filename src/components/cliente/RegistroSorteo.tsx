"use client";

import { useState } from "react";
import Link from "next/link";
import { fmtCaducidad, fmtCLP, telefonoE164 } from "@/lib/helpers";
import { trackRegistroMeta } from "@/lib/metaPixel";
import { SORTEO_LISTO_EVENTO, type SorteoListoDetalle } from "@/components/cliente/CabeceraSorteo";
import { BOTON_PLAN } from "@/components/cliente/planEstilo";

const BOTON_SORTEO = `${BOTON_PLAN} cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`;
// Formulario de /sorteo: datos → códigos → listo. Desde el 23-dic-2026 llega
// un código al correo y otro por SMS al celular, y se necesitan los dos (ver
// /api/sorteo). Si la patente o el correo ya son de un cliente lo decide el
// servidor (ver inscribirEnSorteo en @/lib/sorteo/registro); acá solo se muestra.

type Respuesta =
  | {
      estado: "listo";
      participanteId: string;
      numero: number;
      email: string;
      cupon: { codigo: string; valor: number; fechaCaducidad: string } | null;
    }
  | { estado: "cliente"; participando: true; participanteId: string | null }
  | { estado: "cliente"; participando: false; faltan: string[]; aviso: "correo" | "sms" | null }
  | { estado: "codigos"; comprobante: string }
  | { estado: "error"; error: string };

type Listo = Extract<Respuesta, { estado: "listo" }>;
type ClienteExistente = Extract<Respuesta, { estado: "cliente" }>;

export default function RegistroSorteo() {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [patente, setPatente] = useState("");
  const [acepto, setAcepto] = useState(false);
  const [listo, setListo] = useState<Listo | null>(null);
  const [cliente, setCliente] = useState<ClienteExistente | null>(null);
  const [comprobante, setComprobante] = useState("");
  const [codigoCorreo, setCodigoCorreo] = useState("");
  const [codigoSms, setCodigoSms] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");

  // Sin códigos pide que los manden; con ellos, inscribe.
  async function enviar(codigos?: { comprobante: string; codigoCorreo: string; codigoSms: string }) {
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/sorteo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, email, telefono, patente, acepto, ...codigos }),
      });
      const data: Respuesta = await res.json();
      if (data.estado === "codigos") {
        setComprobante(data.comprobante);
        setCodigoCorreo("");
        setCodigoSms("");
      } else if (data.estado === "listo") {
        setListo(data);
        trackRegistroMeta(data.participanteId);
        const detalle: SorteoListoDetalle = { descuento: data.cupon?.valor ?? null };
        window.dispatchEvent(new CustomEvent(SORTEO_LISTO_EVENTO, { detail: detalle }));
      } else if (data.estado === "cliente") {
        setCliente(data);
        if (data.participando && data.participanteId) trackRegistroMeta(data.participanteId);
      } else {
        setErr(data.error);
      }
    } catch {
      setErr("Sin conexión. Revisa tu internet e intenta de nuevo.");
    }
    setEnviando(false);
  }

  if (listo) {
    return (
      <div className="sorteo-form link-sms-listo">
        <dl>
          <div>
            <dt>Patente</dt>
            <dd>{patente.toUpperCase().replace(/[^A-Z0-9]/g, "")}</dd>
          </div>
          <div>
            <dt>Tu número</dt>
            <dd>
              <strong>{listo.numero}</strong>
            </dd>
          </div>
        </dl>
        {listo.cupon && (
          <p className="hint">
            Tus <strong>{fmtCLP(listo.cupon.valor)} de descuento</strong> para tu primer Lavado Full Túnel ya quedaron en tu patente: solo
            llega y pasa. Código de respaldo <strong>{listo.cupon.codigo}</strong>, válido hasta el{" "}
            {fmtCaducidad(listo.cupon.fechaCaducidad)} (incluido).
          </p>
        )}
        <p className="hint">Te enviamos la confirmación a {listo.email}.</p>
        <Link href="/" className={BOTON_SORTEO}>
          Conoce ZPlash
        </Link>
      </div>
    );
  }

  if (cliente) {
    return (
      <div className="sorteo-form link-sms-listo">
        <h3>Ya eres cliente de ZPlash</h3>
        {cliente.participando ? (
          <p className="hint">
            Esta patente o este correo ya están registrados como cliente, y <strong>ya estás participando en el sorteo</strong>
            {cliente.participanteId ? ". Te enviamos la confirmación al correo que tienes registrado." : "."} ¡Mucha suerte!
          </p>
        ) : (
          <>
            <p className="hint">
              Esta patente o este correo ya están registrados como cliente. Para participar te falta completar{" "}
              {cliente.faltan.length === 1
                ? `tu ${cliente.faltan[0]}`
                : `tu ${cliente.faltan.slice(0, -1).join(", tu ")} y tu ${cliente.faltan[cliente.faltan.length - 1]}`}{" "}
              {!cliente.faltan.includes("correo") ? "en Mi Cuenta" : cliente.faltan.includes("nombre") ? "en el local" : "en el local o en Mi Cuenta"}. Apenas los completes quedas participando
              automáticamente.
            </p>
            {cliente.aviso && (
              <p className="hint">Te lo enviamos también por {cliente.aviso === "correo" ? "correo" : "SMS"} a tus datos registrados.</p>
            )}
            <Link href="/cliente" className={BOTON_SORTEO}>
              Ir a Mi Cuenta
            </Link>
          </>
        )}
      </div>
    );
  }

  if (comprobante) {
    const codigosListos = codigoCorreo.length === 6 && codigoSms.length === 6;
    return (
      <form
        className="sorteo-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (codigosListos && !enviando) enviar({ comprobante, codigoCorreo, codigoSms });
        }}
      >
        <h3 style={{ marginTop: 0 }}>Confirma tu correo y tu celular</h3>
        <p className="hint">
          Te mandamos un código de 6 dígitos a <strong>{email.trim()}</strong> y otro por SMS al <strong>{telefono.trim()}</strong>.
          Necesitas los dos. Si el correo no aparece, revisa spam o promociones.
        </p>
        <div className="field">
          <label htmlFor="sorteo-codigo-correo">Código del correo</label>
          <input
            id="sorteo-codigo-correo"
            value={codigoCorreo}
            onChange={(e) => setCodigoCorreo(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="off"
            placeholder="123456"
            disabled={enviando}
          />
        </div>
        <div className="field">
          <label htmlFor="sorteo-codigo-sms">Código del SMS</label>
          <input
            id="sorteo-codigo-sms"
            value={codigoSms}
            onChange={(e) => setCodigoSms(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            disabled={enviando}
          />
        </div>
        <button type="submit" className={BOTON_SORTEO} disabled={enviando || !codigosListos}>
          {enviando ? "Inscribiendo..." : "Confirmar y participar"}
        </button>
        <button type="button" className="link-sms-alt" disabled={enviando} onClick={() => enviar()}>
          Mandarme códigos nuevos
        </button>
        <button
          type="button"
          className="link-sms-alt"
          disabled={enviando}
          onClick={() => {
            setComprobante("");
            setErr("");
          }}
        >
          Corregir mis datos
        </button>
        <div className="err" role="alert">
          {err}
        </div>
      </form>
    );
  }

  const completo = nombre.trim() && email.trim() && !!telefonoE164(telefono) && patente.trim() && acepto;

  return (
    <form
      className="sorteo-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (completo && !enviando) enviar();
      }}
    >
      <div className="field">
        <label htmlFor="sorteo-nombre">Nombre</label>
        <input
          id="sorteo-nombre"
          name="name"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoComplete="name"
          autoCapitalize="words"
          disabled={enviando}
        />
      </div>
      <div className="field">
        <label htmlFor="sorteo-email">Correo</label>
        <input
          id="sorteo-email"
          name="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          inputMode="email"
          autoComplete="email"
          disabled={enviando}
        />
      </div>
      <div className="field">
        <label htmlFor="sorteo-telefono">Celular</label>
        <input
          id="sorteo-telefono"
          name="tel"
          type="tel"
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
          placeholder="+56 9 1234 5678"
          inputMode="tel"
          autoComplete="tel"
          disabled={enviando}
        />
      </div>
      <div className="field">
        <label htmlFor="sorteo-patente">Patente</label>
        <input
          id="sorteo-patente"
          name="patente"
          className="plate-input patente-cl-input"
          autoComplete="off"
          value={patente}
          onChange={(e) => setPatente(e.target.value.toUpperCase())}
          placeholder="ABCD12"
          autoCapitalize="characters"
          disabled={enviando}
        />
      </div>
      <label className="sorteo-acepto">
        <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} disabled={enviando} />
        <span>
          Acepto las <Link href="/sorteo/bases" target="_blank">bases del sorteo</Link> y la{" "}
          <Link href="/privacidad" target="_blank">política de privacidad</Link>.
        </span>
      </label>
      <button type="submit" className={BOTON_SORTEO} disabled={enviando || !completo}>
        {enviando ? "Enviando..." : "Registrarme"}
      </button>
      <div className="err" role="alert">
        {err}
      </div>
    </form>
  );
}
