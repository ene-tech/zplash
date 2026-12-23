"use client";

import { useState } from "react";
import { Gift } from "lucide-react";
import { NumeroLavados } from "@/components/cliente/planVisual";
import { AdmitOneTicket } from "@/components/ui/admit-one-ticket";
import { fmtCaducidad } from "@/lib/helpers/fechas";

// /regalo/[token]: quien recibió tickets ve qué le llegó y registra su
// patente. El regalo va con la forma de ticket de los descuentos; la
// asignación (flota) en una tarjeta sobria.

export interface EnvioPublico {
  regalo: boolean;
  remitente: string;
  destinatario: string;
  cantidad: number;
  disponibles: number;
  vence: string | null;
  estado: "pendiente" | "registrado" | "anulado";
  patente: string | null;
}

const lavados = (n: number) => (n === 1 ? "1 lavado Full Túnel" : `${n} lavados Full Túnel`);

export default function RecibirTickets({ token, envio }: { token: string; envio: EnvioPublico }) {
  const [patente, setPatente] = useState("");
  const [registrada, setRegistrada] = useState(envio.estado === "registrado" ? envio.patente : null);
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");
  const quien = envio.remitente || "Un cliente de ZPlash";
  const hola = envio.destinatario.split(" ")[0];

  async function registrar() {
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch(`/api/regalo/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente }),
      });
      const data: { ok: boolean; patente?: string; error?: string } = await res.json();
      if (data.ok && data.patente) setRegistrada(data.patente);
      else setErr(data.error || "No se pudo registrar, intenta de nuevo");
    } catch {
      setErr("Sin conexión. Revisa tu internet e intenta de nuevo.");
    }
    setEnviando(false);
  }

  const vigencia = envio.vence ? `Válido hasta el ${fmtCaducidad(envio.vence)} (incluido)` : "";

  const resumen = envio.regalo ? (
    <AdmitOneTicket talon="REGALO" marcaAgua={<Gift size={52} strokeWidth={1.5} />}>
      <span className="text-[15px] leading-tight font-bold">De parte de {quien}</span>
      <span className="my-2.5 flex items-center gap-3">
        <span className="sr-only">{lavados(envio.cantidad)}</span>
        <NumeroLavados lavados={String(envio.cantidad)} className="m-0 text-[39px]" />
        <span className="text-[13px] leading-[1.1] font-bold">
          {envio.cantidad === 1 ? "lavado" : "lavados"}
          <br />
          Full Túnel
        </span>
      </span>
      <span className="text-[12px] leading-[1.35] font-semibold">
        Con aspirado autoservicio
        {vigencia && <span className="block">{vigencia}</span>}
      </span>
    </AdmitOneTicket>
  ) : (
    <div className="card recibir-asignacion">
      <strong>{lavados(envio.cantidad)}</strong>
      <span className="hint">
        {envio.cantidad === 1 ? "Asignado" : "Asignados"} por {quien}, con aspirado autoservicio.
        {vigencia && <span className="block">{vigencia}</span>}
      </span>
    </div>
  );

  if (envio.estado === "anulado") {
    return (
      <>
        <h2>Este envío fue anulado</h2>
        <p className="hint">{quien} lo anuló. Si crees que es un error, pídele que te lo mande de nuevo.</p>
      </>
    );
  }

  if (registrada) {
    return (
      <>
        <h2>¡Listo, {hola}!</h2>
        {resumen}
        <p className="hint">
          {envio.cantidad === 1 ? "Tu lavado quedó" : "Tus lavados quedaron"} para la patente <strong>{registrada}</strong>. Al llegar al local
          solo dila: no necesitas mostrar nada.
        </p>
        <p className="hint">ZPlash Car Wash · Prieto Norte 71, Temuco.</p>
      </>
    );
  }

  if (!envio.disponibles) {
    return (
      <>
        <h2>Estos lavados ya se usaron</h2>
        <p className="hint">No quedan lavados disponibles en este envío.</p>
      </>
    );
  }

  return (
    <>
      <h2>{envio.regalo ? `${hola}, te regalaron lavados` : `${hola}, te asignaron lavados`}</h2>
      {resumen}
      <p className="hint">Escribe la patente del auto que vas a lavar. Después solo la dices al llegar al local.</p>
      <div className="card recibir-form">
        <div className="field">
          <label htmlFor="regalo-patente">Patente</label>
          <input
            id="regalo-patente"
            value={patente}
            onChange={(e) => setPatente(e.target.value.toUpperCase())}
            placeholder="ABCD12"
            autoCapitalize="characters"
            disabled={enviando}
          />
        </div>
        <button type="button" className="btn" disabled={enviando || !patente.trim()} onClick={registrar}>
          {enviando ? "Registrando..." : "Registrar mi patente"}
        </button>
        <div className="err" role="alert">
          {err}
        </div>
      </div>
    </>
  );
}
