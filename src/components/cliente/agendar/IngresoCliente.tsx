"use client";

import { useState, type FormEvent } from "react";

async function pedir(url: string, cuerpo: object) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  return { res, data: await res.json() };
}

/** Ingreso a la cuenta dentro de la agenda: correo y código, los mismos dos
 * pasos y la misma sesión de Mi Cuenta (ver OtpLoginForm y /api/cliente/otp). */
export default function IngresoCliente({ alIngresar }: { alIngresar: () => Promise<void> }) {
  const [correo, setCorreo] = useState("");
  const [solicitud, setSolicitud] = useState<{ id: string; destino: string } | null>(null);
  const [codigo, setCodigo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!solicitud && !correo.trim()) return setError("Escribe tu correo.");
    if (solicitud && !/^\d{6}$/.test(codigo)) return setError("El código tiene 6 dígitos.");
    setError("");
    setEnviando(true);
    try {
      if (!solicitud) {
        const { res, data } = await pedir("/api/cliente/otp/solicitar", { email: correo.trim() });
        if (res.ok) setSolicitud({ id: data.solicitudId, destino: data.email });
        else if (res.status === 404) setError("No encontramos ese correo. Prueba con otro o sigue como cliente nuevo.");
        else setError(data.error || "No se pudo enviar el código");
        return;
      }
      const { res, data } = await pedir("/api/cliente/otp/verificar", { solicitudId: solicitud.id, codigo });
      if (!res.ok) return setError(data.error || "Código incorrecto");
      // Con la sesión cargada este formulario desaparece; si sigue acá, falló.
      await alIngresar();
      setSolicitud(null);
      setCodigo("");
      setError("No pudimos cargar tu cuenta. Intenta de nuevo.");
    } catch {
      setError("Sin conexión. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} noValidate>
      {solicitud ? (
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="ingreso-codigo">Código del correo *</label>
          <input
            id="ingreso-codigo"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            maxLength={6}
            autoFocus
          />
          <p style={{ color: "var(--gray)", fontSize: 12.5, margin: "6px 0 0" }}>
            Lo mandamos a {solicitud.destino} y vence en 5 minutos.{" "}
            <button
              type="button"
              disabled={enviando}
              onClick={() => {
                setSolicitud(null);
                setCodigo("");
                setError("");
              }}
              style={{ background: "none", border: 0, padding: 0, color: "var(--gold)", textDecoration: "underline", cursor: "pointer", font: "inherit" }}
            >
              Cambiar correo o pedir otro
            </button>
          </p>
        </div>
      ) : (
        <div className="field" style={{ marginTop: 14 }}>
          <label htmlFor="ingreso-correo">Tu correo *</label>
          <input
            id="ingreso-correo"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            placeholder="correo@ejemplo.com"
          />
          <p style={{ color: "var(--gray)", fontSize: 12.5, margin: "6px 0 0" }}>
            El que tienes registrado en ZPlash. Te mandamos un código para ingresar y cargamos tus datos.
          </p>
        </div>
      )}
      {error && (
        <div className="err" role="alert" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}
      <button type="submit" className="btn" style={{ marginTop: 16, width: "100%" }} disabled={enviando}>
        {solicitud ? (enviando ? "Ingresando..." : "Ingresar") : enviando ? "Enviando código..." : "Enviarme el código"}
      </button>
    </form>
  );
}
