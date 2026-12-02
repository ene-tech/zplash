"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { FONDO_TICKET, lanzarPolvo, MontoRodante, sinAnimaciones, type FaseCupon } from "@/components/ui/coupon-dust";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDescartable } from "@/hooks/useDescartable";
import { fmtCaducidad, fmtCLP } from "@/lib/helpers";

const DISMISS_KEY = "zplash_popup_descuento_bienvenida";
// El pop-up no salta encima del primer pantallazo: aparece cuando el visitante
// ya alcanzó a ver de qué se trata el sitio. Se descarta para siempre
// (localStorage, no sessionStorage): quien lo cerró o ya canjeó no tiene por
// qué volver a verlo en cada visita.
const DELAY_MS = 3500;
// Llegó por el link de un cliente (ver @/lib/referidos): vino a buscar el
// regalo, así que no se le hace esperar.
const DELAY_REFERIDO_MS = 600;

// Medidas del chip que queda junto al precio; las mismas de .promo-cupon-chip
// en globals.css. El polvo necesita saber dónde aterriza antes de que se abra.
const CHIP_ANCHO = 64;
const CHIP_ALTO = 24;
const CHIP_AIRE = 8;

type Emitido = { codigo: string; valor: number; fechaCaducidad: string; correoEnviado: boolean; smsEnviado?: boolean };

// Captura de clientes nuevos en la landing: patente + correo a cambio del
// descuento de primera vez (el mismo de la Opción 5 del bot de WhatsApp, ver
// /api/cliente/descuento-bienvenida). `valor`/`dias` llegan desde el server
// para que el texto no se desincronice del cupón que se emite de verdad, y
// `precio` es el del lavado único que muestra la misma landing.
export default function DescuentoBienvenidaModal({ valor, dias, precio }: { valor: number; dias: number; precio: number }) {
  const [descartado, descartar] = useDescartable(DISMISS_KEY);
  // Lazy y no en un efecto: en el server da "" y en el cliente el ref, pero el
  // diálogo arranca cerrado en los dos, así que no hay diferencia de hidratación.
  const [ref] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("ref") || ""));
  const [listo, setListo] = useState(false);
  // Con ref el descarte guardado no lo esconde, así que cerrar necesita su
  // propio estado para esta visita.
  const [cerrado, setCerrado] = useState(false);
  const cerrar = () => {
    setCerrado(true);
    descartar();
  };

  useEffect(() => {
    const t = setTimeout(() => setListo(true), ref ? DELAY_REFERIDO_MS : DELAY_MS);
    return () => clearTimeout(t);
  }, [ref]);

  return (
    <Dialog open={listo && (!descartado || !!ref) && !cerrado} onOpenChange={(open) => !open && cerrar()}>
      <DialogContent className="promo-popup">
        <Contenido valor={valor} dias={dias} precio={precio} refAmigo={ref} cerrar={cerrar} />
      </DialogContent>
    </Dialog>
  );
}

// Aparte del Dialog para que cerrar a mitad de la animación la desmonte y la corte.
function Contenido({
  valor,
  dias,
  precio,
  refAmigo,
  cerrar,
}: {
  valor: number;
  dias: number;
  precio: number;
  refAmigo: string;
  cerrar: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [patente, setPatente] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [err, setErr] = useState("");
  const [emitido, setEmitido] = useState<Emitido | null>(null);
  const [fase, setFase] = useState<FaseCupon>(0);

  const tarjetaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ticketRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const precioRef = useRef<HTMLSpanElement>(null);

  // La animación parte recién con el cupón ya emitido: si la API rechaza la
  // patente, el ticket sigue entero y solo aparece el error.
  useEffect(() => {
    if (!emitido) return;
    const tarjeta = tarjetaRef.current;
    const canvas = canvasRef.current;
    const ticket = ticketRef.current;
    const chip = chipRef.current;
    const monto = precioRef.current;
    if (!tarjeta || !canvas || !ticket || !chip || !monto) return;
    // En celular el formulario pudo quedar corrido hacia abajo por el teclado.
    tarjeta.parentElement?.scrollTo({ top: 0 });
    if (sinAnimaciones()) {
      const raf = requestAnimationFrame(() => setFase(4));
      return () => cancelAnimationFrame(raf);
    }
    const marco = tarjeta.getBoundingClientRect();
    const caja = monto.getBoundingClientRect();
    return lanzarPolvo({
      tarjeta,
      canvas,
      ticket,
      chip,
      destino: new DOMRect(
        caja.x - marco.x - CHIP_AIRE - CHIP_ANCHO,
        caja.y - marco.y + (caja.height - CHIP_ALTO) / 2,
        CHIP_ANCHO,
        CHIP_ALTO
      ),
      onFase: setFase,
    });
  }, [emitido]);

  async function enviar() {
    if (enviando || emitido) return;
    if (!nombre.trim()) {
      setErr("Escribe tu nombre.");
      return;
    }
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/cliente/descuento-bienvenida", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, patente, email, telefono, ref: refAmigo }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErr(data.error || "No pudimos generar tu descuento, intenta de nuevo.");
        return;
      }
      setEmitido(data);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  const terminado = fase === 4;
  const ocupado = enviando || (!!emitido && !terminado);
  // El monto que manda es el del cupón emitido: si la patente ya tenía uno
  // pendiente, la API devuelve ese y puede ser distinto al anunciado.
  const descuento = emitido?.valor ?? valor;

  let aviso = "";
  if (emitido) {
    aviso = `Ahora solo llegar y pasar: aplicamos tus ${fmtCLP(emitido.valor)} de descuento de forma automática en tu próxima visita.`;
    if (emitido.correoEnviado) aviso += ` Te mandamos el detalle a ${email}${emitido.smsEnviado ? " y por SMS" : ""}.`;
    else if (emitido.smsEnviado) aviso += " Te mandamos el detalle por SMS.";
    else aviso += " No alcanzamos a enviarte el correo, pero el descuento ya quedó guardado.";
  }

  return (
    <div ref={tarjetaRef} className="promo-cupon" data-fase={fase}>
      <DialogTitle className="promo-cupon-titulo">
        {terminado ? "¡Listo! Ya tenemos tu patente" : refAmigo ? "Un amigo te hizo un regalo" : "¿Primera vez en ZPlash?"}
      </DialogTitle>

      <div className="promo-cupon-slot">
        <div ref={ticketRef} className="promo-cupon-ticket" style={{ background: FONDO_TICKET }} aria-hidden={terminado}>
          <span className="promo-cupon-ticket-monto">
            <strong>{fmtCLP(valor)}</strong>
            <span>{refAmigo ? "de regalo en tu próximo Lavado Full Túnel" : "de descuento en tu primer Lavado Full Túnel"}</span>
          </span>
          <span className="promo-cupon-ticket-dias">
            <strong>{dias}</strong>
            <span>días</span>
          </span>
        </div>
        {/* El mensaje vende lo que de verdad pasa: el cupón queda atado a la
            patente, así que el operador lo ve solo al escanear (ver
            OperadorFoundResult) y el cliente no tiene que hacer nada. El
            código va abajo, como respaldo, no como instrucción. */}
        <div className="promo-cupon-guardado" aria-hidden={!terminado}>
          <span className="promo-cupon-check">
            <Check size={18} strokeWidth={3} aria-hidden="true" />
          </span>
          <span>
            <strong>Guardado en {patente}</strong>
            <span>−{fmtCLP(descuento)} en tu Lavado Full Túnel</span>
          </span>
        </div>
      </div>

      {/* Formulario y confirmación comparten la misma celda: el pop-up no
          cambia de alto y el polvo aterriza donde se midió. */}
      <div className="promo-cupon-cuerpo">
        <div className="promo-cupon-form" inert={!!emitido}>
          <DialogDescription className="promo-cupon-texto">
            {/* Con ref vale también para clientes actuales (ver /api/cliente/descuento-bienvenida). */}
            Deja tu nombre, patente y correo y te mandamos el descuento, válido por {dias} días.
          </DialogDescription>

          {/* En la misma fila: otro campo apilado sacaría el botón de la pantalla en celulares. */}
          <div className="promo-cupon-fila">
            <div className="promo-cupon-campo">
              <label htmlFor="promo-nombre">Nombre</label>
              <input
                id="promo-nombre"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && enviar()}
                placeholder="Tu nombre"
                maxLength={40}
                autoComplete="given-name"
              />
            </div>
            <div className="promo-cupon-campo">
              <label htmlFor="promo-patente">Patente</label>
              <input
                id="promo-patente"
                value={patente}
                onChange={(e) => setPatente(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === "Enter" && enviar()}
                placeholder="AB1234"
                maxLength={6}
                autoComplete="off"
                style={{ textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 700 }}
              />
            </div>
          </div>

          <div className="promo-cupon-campo">
            <label htmlFor="promo-email">Correo</label>
            <input
              id="promo-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && enviar()}
              placeholder="correo@ejemplo.com"
            />
          </div>

          {/* Opcional: con el celular le llega también por SMS. */}
          <div className="promo-cupon-campo">
            <label htmlFor="promo-telefono">Celular (opcional, te lo mandamos por SMS)</label>
            <input
              id="promo-telefono"
              type="tel"
              inputMode="tel"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && enviar()}
              placeholder="9 1234 5678"
              autoComplete="tel"
            />
          </div>

          <div className="promo-cupon-error" role="alert">
            {err}
          </div>
        </div>

        {emitido && (
          <div className="promo-cupon-listo" aria-hidden={!terminado}>
            <p className="promo-cupon-texto">{aviso}</p>
            <p className="promo-cupon-codigo">{emitido.codigo}</p>
            <p className="promo-cupon-nota">
              Tu código de respaldo · válido hasta el {fmtCaducidad(emitido.fechaCaducidad)} (incluido)
            </p>
          </div>
        )}
      </div>

      <div className="promo-cupon-total">
        <span className="promo-cupon-total-nombre">
          Lavado Full Túnel
          <span className="promo-cupon-ahorro" aria-hidden={fase < 3}>
            Ahorras {fmtCLP(descuento)}
          </span>
        </span>
        <span className="promo-cupon-precio">
          <span className="promo-cupon-chip-slot" aria-hidden="true">
            <span ref={chipRef} className="promo-cupon-chip" style={{ background: FONDO_TICKET }}>
              −{fmtCLP(descuento)}
            </span>
          </span>
          <span ref={precioRef} className="promo-cupon-montos">
            <s className="promo-cupon-antes">
              <span className="sr-only">Precio normal: </span>
              {fmtCLP(precio)}
            </s>
            <MontoRodante texto={fmtCLP(Math.max(0, precio - (fase >= 3 ? descuento : valor)))} />
          </span>
        </span>
      </div>

      <button type="button" className="promo-cupon-boton" onClick={terminado ? cerrar : enviar} disabled={ocupado}>
        {ocupado && <LoaderCircle size={20} className="animate-spin" aria-hidden="true" />}
        {ocupado ? "Generando..." : terminado ? "Entendido" : "Quiero mi descuento"}
      </button>
      <button
        type="button"
        className="promo-cupon-descartar"
        onClick={cerrar}
        style={{ visibility: emitido ? "hidden" : undefined }}
      >
        No, gracias
      </button>

      <canvas ref={canvasRef} className="promo-cupon-canvas" aria-hidden="true" />
      <div className="sr-only" aria-live="polite">
        {terminado ? `Descuento guardado. ${aviso}` : ""}
      </div>
    </div>
  );
}
