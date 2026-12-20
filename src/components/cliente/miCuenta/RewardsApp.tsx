"use client";

import { motion, useReducedMotion } from "motion/react";
import type { EstadoNivel } from "@/lib/helpers/niveles";
import { SELLOS_DE_PARTIDA, SELLOS_POR_TARJETA, type TarjetaFidelidad } from "@/lib/helpers/fidelidad";

// Rewards en Inicio de la app: la tarjeta de 10 sellos (ver
// @/lib/helpers/fidelidad). La categoría (ver @/lib/helpers/niveles) va aparte,
// con su barra bajo el nombre, en SaludoApp (pedido del dueño, 20-dic-2026).
// Las dos van por cuenta (correo) y suman todas sus patentes, pero son programas
// distintos: la categoría mira los lavados de los últimos 90 días y la tarjeta
// los junta sin plazo hasta el lavado gratis.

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
          ? `¡Completaste tu tarjeta! ${regaloDisponible ? "Tu lavado gratis está en Tickets y Descuentos." : "Tu próximo lavado empieza una nueva."}`
          : `${completas === 0 && sellos === SELLOS_DE_PARTIDA ? `Te regalamos ${SELLOS_DE_PARTIDA} lavados para partir. ` : ""}Te ${
              faltan === 1 ? "falta 1 lavado" : `faltan ${faltan} lavados`
            } para ganar un lavado gratis. Lo puedes usar en cualquier auto.`}
        {completas > 0 && faltan > 0 && ` Ya completaste ${completas}.`}
      </p>
    </section>
  );
}

export interface Rewards {
  nivel: EstadoNivel;
  fidelidad: TarjetaFidelidad;
  /** Le queda un lavado gratis sin usar: si no, la tarjeta llena no lo anuncia. */
  regaloDisponible: boolean;
}

export function RewardsApp({ fidelidad, regaloDisponible }: Omit<Rewards, "nivel">) {
  return (
    <div className="app-rewards">
      <h3>Tus rewards</h3>
      <TarjetaSellos tarjeta={fidelidad} regaloDisponible={regaloDisponible} />
    </div>
  );
}
