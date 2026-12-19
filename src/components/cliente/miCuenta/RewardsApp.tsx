"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Award, Droplets } from "lucide-react";
import { fmtCLP } from "@/lib/helpers/precios";
import { DIAS_VENTANA_NIVEL, NIVELES, type EstadoNivel } from "@/lib/helpers/niveles";
import { SELLOS_POR_TARJETA, type TarjetaFidelidad } from "@/lib/helpers/fidelidad";
import { COLOR_NIVEL } from "@/components/NivelBadge";

// Rewards en Inicio de la app: categoría del cliente (ver @/lib/helpers/niveles)
// y tarjeta de 20 sellos (ver @/lib/helpers/fidelidad). Las dos van por patente,
// así que con varios vehículos se elige cuál mirar. No se anuncian beneficios
// ni premio: todavía no están definidos.

function Categoria({ estado }: { estado: EstadoNivel }) {
  const { nivel, siguiente } = estado;
  const actual = NIVELES.findIndex((n) => n.id === nivel.id);
  return (
    <section className="app-nivel" style={{ "--nivel": COLOR_NIVEL[nivel.id] } as React.CSSProperties} aria-label={`Tu categoría: ${nivel.nombre}`}>
      <div className="app-nivel-cabeza">
        <span className="app-nivel-medalla" aria-hidden>
          <Award size={30} strokeWidth={1.8} />
        </span>
        <div>
          <span>Tu categoría</span>
          <strong>{nivel.nombre}</strong>
        </div>
      </div>
      <ol className="app-nivel-ruta">
        {NIVELES.map((n, i) => (
          <li key={n.id} className={i === actual ? "actual" : i < actual ? "pasado" : undefined} aria-current={i === actual ? "step" : undefined}>
            {/* Cada tramo se llena con lo avanzado hacia la categoría siguiente. */}
            <span aria-hidden>
              <i style={{ width: `${i < actual ? 100 : i === actual ? Math.max(6, estado.avance * 100) : 0}%` }} />
            </span>
            {n.nombre}
          </li>
        ))}
      </ol>
      <p>
        {siguiente ? (
          <>
            Te faltan <b>{fmtCLP(estado.faltaParaSubir)}</b> en lavados para ser <b>{siguiente.nombre}</b>.
          </>
        ) : (
          "Estás en la categoría más alta. ¡Gracias por preferirnos!"
        )}{" "}
        <small>Cuenta lo que pagas en lavados, packs y planes en los últimos {DIAS_VENTANA_NIVEL} días.</small>
      </p>
    </section>
  );
}

function TarjetaSellos({ tarjeta }: { tarjeta: TarjetaFidelidad }) {
  const quieto = useReducedMotion();
  const { sellos, completas } = tarjeta;
  const faltan = SELLOS_POR_TARJETA - sellos;
  return (
    <section className="app-sellos" aria-label={`Tarjeta de fidelidad: ${sellos} de ${SELLOS_POR_TARJETA} sellos`}>
      <div className="app-sellos-cabeza">
        <h3>Tarjeta de fidelidad</h3>
        <strong>
          {sellos}
          <small>/{SELLOS_POR_TARJETA}</small>
        </strong>
      </div>
      <div className="app-sellos-grilla" aria-hidden>
        {Array.from({ length: SELLOS_POR_TARJETA }, (_, i) =>
          i < sellos ? (
            <motion.span
              key={i}
              className="on"
              initial={quieto ? false : { scale: 1.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1, rotate: ((i * 7) % 5) * 5 - 10 }}
              transition={{ duration: 0.25, delay: quieto ? 0 : 0.25 + i * 0.04 }}
            >
              <Droplets size={22} strokeWidth={2} />
            </motion.span>
          ) : (
            <span key={i}>{i + 1}</span>
          )
        )}
      </div>
      <p>
        {faltan === 0
          ? "¡Completaste tu tarjeta! Tu próximo lavado empieza una nueva."
          : sellos === 0
            ? "Cada lavado marca un sello en esta tarjeta."
            : `Te ${faltan === 1 ? "falta 1 sello" : `faltan ${faltan} sellos`} para completarla.`}
        {completas > 0 && faltan > 0 && ` Ya completaste ${completas}.`}
      </p>
    </section>
  );
}

export function RewardsApp({
  patentes,
  niveles,
  fidelidad,
}: {
  patentes: string[];
  niveles: Record<string, EstadoNivel>;
  fidelidad: Record<string, TarjetaFidelidad>;
}) {
  const conDatos = patentes.filter((p) => niveles[p] && fidelidad[p]);
  const [elegida, setElegida] = useState("");
  const patente = conDatos.includes(elegida) ? elegida : conDatos[0];
  if (!patente) return null;
  return (
    <div className="app-rewards">
      <h3>Tus rewards</h3>
      {conDatos.length > 1 && <ElegirPatente patentes={conDatos} actual={patente} onElegir={setElegida} />}
      <Categoria estado={niveles[patente]} />
      <TarjetaSellos key={patente} tarjeta={fidelidad[patente]} />
    </div>
  );
}

function ElegirPatente({ patentes, actual, onElegir }: { patentes: string[]; actual: string; onElegir: (p: string) => void }) {
  return (
    <div className="app-chips" role="group" aria-label="Vehículo">
      {patentes.map((p) => (
        <button key={p} type="button" className={p === actual ? "on" : undefined} aria-pressed={p === actual} onClick={() => onElegir(p)}>
          {p}
        </button>
      ))}
    </div>
  );
}
