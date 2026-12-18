"use client";

import { useState } from "react";
import Link from "next/link";
import { fmtCaducidad, fmtCLP } from "@/lib/helpers";
import { trackRegistroMeta } from "@/lib/metaPixel";
import { BOTON_PLAN } from "@/components/cliente/planEstilo";

const BOTON_SORTEO = `${BOTON_PLAN} cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`;
// Formulario de /sorteo: datos → código del correo → listo. A qué correo va
// el código y qué pasa con la ficha lo decide el servidor (ver
// inscribirEnSorteo en @/lib/sorteo/registro); acá solo se muestra.

type Respuesta =
  | {
      estado: "listo";
      participanteId: string;
      numero: number;
      ficha: "nueva" | "actualizar" | "dueno" | "sin_cambios";
      email: string;
      cupon: { codigo: string; valor: number; fechaCaducidad: string } | null;
    }
  | { estado: "codigo"; solicitudId: string; email: string; alCorreoRegistrado: boolean }
  | { estado: "error"; error: string };

type Listo = Extract<Respuesta, { estado: "listo" }>;

export default function RegistroSorteo() {
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("+569");
  const [patente, setPatente] = useState("");
  const [acepto, setAcepto] = useState(false);
  const [solicitud, setSolicitud] = useState<{ id: string; email: string; alCorreoRegistrado: boolean } | null>(null);
  const [codigo, setCodigo] = useState("");
  const [listo, setListo] = useState<Listo | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");

  async function enviar(extra: { solicitudId?: string; codigoVerificacion?: string } = {}) {
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/sorteo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, email, telefono, patente, acepto, ...extra }),
      });
      const data: Respuesta = await res.json();
      if (data.estado === "listo") {
        setListo(data);
        trackRegistroMeta(data.participanteId);
      } else if (data.estado === "codigo") {
        setSolicitud({ id: data.solicitudId, email: data.email, alCorreoRegistrado: data.alCorreoRegistrado });
        setCodigo("");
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
        <h3>¡Ya estás participando!</h3>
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
        {listo.ficha === "sin_cambios" && (
          <p className="hint">Tus datos de cliente no se cambiaron. Si quieres actualizarlos, pídelo en el local o en Mi Cuenta.</p>
        )}
        <p className="hint">Te enviamos la confirmación a {listo.email}.</p>
        <Link href="/" className={BOTON_SORTEO}>
          Conoce ZPlash
        </Link>
      </div>
    );
  }

  if (solicitud) {
    return (
      <div className="sorteo-form">
        <h3 style={{ marginTop: 0 }}>Revisa tu correo</h3>
        <p className="hint">
          {solicitud.alCorreoRegistrado
            ? "Esta patente ya está registrada en ZPlash. Para cuidar tus datos te mandamos un código de 6 dígitos al correo que tiene registrado. Si no es tuyo, pídele el código a quien lo use, o acércate al local."
            : `Te mandamos un código de 6 dígitos a ${solicitud.email}. Si no lo ves, revisa spam o promociones.`}
        </p>
        <div className="field">
          <input
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Código"
            aria-label="Código de 6 dígitos"
          />
        </div>
        <button
          type="button"
          className={BOTON_SORTEO}
          disabled={enviando || codigo.length !== 6}
          onClick={() => enviar({ solicitudId: solicitud.id, codigoVerificacion: codigo })}
        >
          {enviando ? "Inscribiendo..." : "Confirmar y participar"}
        </button>
        <button type="button" className="link-sms-alt" disabled={enviando} onClick={() => setSolicitud(null)}>
          Corregir mis datos
        </button>
        <div className="err" role="alert">
          {err}
        </div>
      </div>
    );
  }

  const completo = nombre.trim() && email.trim() && telefono.replace(/\D/g, "").length >= 11 && patente.trim() && acepto;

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
        <input id="sorteo-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" disabled={enviando} />
      </div>
      <div className="field">
        <label htmlFor="sorteo-email">Correo</label>
        <input
          id="sorteo-email"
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
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
          inputMode="tel"
          autoComplete="tel"
          disabled={enviando}
        />
      </div>
      <div className="field">
        <label htmlFor="sorteo-patente">Patente</label>
        <input
          id="sorteo-patente"
          className="plate-input patente-cl-input"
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
