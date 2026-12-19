"use client";

import { motion, useReducedMotion } from "motion/react";
import { Award } from "lucide-react";
import { DIAS_VENTANA_NIVEL, NIVELES, lavadosParaSubir, type EstadoNivel } from "@/lib/helpers/niveles";
import { SELLOS_POR_TARJETA, type TarjetaFidelidad } from "@/lib/helpers/fidelidad";
import { COLOR_NIVEL } from "@/components/NivelBadge";

// Rewards en Inicio de la app: categoría del cliente (ver @/lib/helpers/niveles)
// y tarjeta de 12 sellos (ver @/lib/helpers/fidelidad). Las dos van por
// cuenta (correo) y suman todas sus patentes, pero son programas distintos: la
// categoría es por plata gastada y la tarjeta por cantidad de lavados (reglas
// del dueño, 19-dic-2026).

function Categoria({ estado, precioLavado }: { estado: EstadoNivel; precioLavado: number }) {
  const { nivel, siguiente } = estado;
  const lavados = lavadosParaSubir(estado.faltaParaSubir, precioLavado);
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
            {lavados === 1 ? "Te falta" : "Te faltan"} <b>{lavados === 1 ? "1 lavado" : `${lavados} lavados`}</b> para ser <b>{siguiente.nombre}</b>.
          </>
        ) : (
          "Estás en la categoría más alta. ¡Gracias por preferirnos!"
        )}{" "}
        <small>
          Suma lo que gastas en lavados y tienda con todas tus patentes en los últimos {DIAS_VENTANA_NIVEL} días. Los planes y packs cuentan
          cuando los pagas, no en cada pasada.
        </small>
      </p>
    </section>
  );
}

function TarjetaSellos({ tarjeta, regaloDisponible }: { tarjeta: TarjetaFidelidad; regaloDisponible: boolean }) {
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
              // Timbre de tinta con la Z (scripts/generar-sellos-tinta.cjs). Cada
              // uno con otra variante y otro giro, como puestos a mano.
              style={{ backgroundImage: `url(/sellos/z-${(i % 3) + 1}.png)` }}
              initial={quieto ? false : { scale: 1.5, opacity: 0 }}
              animate={{ scale: 1.14, opacity: 1, rotate: [-11, 6, -4, 13, -7, 3, 9][i % 7] }}
              transition={{ duration: 0.25, delay: quieto ? 0 : 0.25 + i * 0.04 }}
            />
          ) : (
            <span key={i}>{i + 1}</span>
          )
        )}
      </div>
      <p>
        {faltan === 0
          ? `¡Completaste tu tarjeta! ${regaloDisponible ? "Tu regalo está en Tickets y Descuentos." : "Tu próximo lavado empieza una nueva."}`
          : sellos === 0
            ? "Junta 12 lavados y llévate un regalo: un producto Zuper o un lavado gratis."
            : `Te ${faltan === 1 ? "falta 1 lavado" : `faltan ${faltan} lavados`} para tu regalo: un producto Zuper o un lavado gratis.`}
        {completas > 0 && faltan > 0 && ` Ya completaste ${completas}.`}
      </p>
    </section>
  );
}

export interface Rewards {
  nivel: EstadoNivel;
  fidelidad: TarjetaFidelidad;
  /** Le queda un regalo sin usar: si no, la tarjeta llena no lo anuncia. */
  regaloDisponible: boolean;
  /** Precio normal del Full Túnel, para decir en lavados lo que falta. */
  precioLavado: number;
}

export function RewardsApp({ nivel, fidelidad, regaloDisponible, precioLavado }: Rewards) {
  return (
    <div className="app-rewards">
      <h3>Tus rewards</h3>
      <Categoria estado={nivel} precioLavado={precioLavado} />
      <TarjetaSellos tarjeta={fidelidad} regaloDisponible={regaloDisponible} />
    </div>
  );
}
