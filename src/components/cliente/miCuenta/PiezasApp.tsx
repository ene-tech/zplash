"use client";

import { useEffect, useState } from "react";
import { animate, motion, useReducedMotion } from "motion/react";
import { Gift, House, ShoppingBag, Ticket, UserRound, type LucideIcon } from "lucide-react";
import { fmtFecha } from "@/lib/helpers";
import { NIVELES, type EstadoNivel } from "@/lib/helpers/niveles";
import { COLOR_NIVEL } from "@/components/NivelBadge";

// Piezas visuales que solo usa Mi Cuenta dentro de la app nativa (ver
// MiCuentaTab). Estilos en globals.css, bloque "App nativa". El lenguaje
// (tarjeta principal con cuadrícula, números que cuentan, barra flotante con
// indicador que se desliza) viene del dashboard Halden de 21st.dev.

const SUAVE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Entrada en orden de lectura: cada bloque sube un poco después del anterior. */
export function Aparece({ orden = 0, children }: { orden?: number; children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: SUAVE, delay: orden * 0.06 }}>
      {children}
    </motion.div>
  );
}

/** Número que cuenta hasta su valor (directo si el teléfono pide menos movimiento). */
function Numero({ valor }: { valor: number }) {
  const quieto = useReducedMotion();
  const [visto, setVisto] = useState(0);
  useEffect(() => {
    if (quieto) return;
    const c = animate(0, valor, { duration: 0.9, ease: SUAVE, onUpdate: (x) => setVisto(Math.round(x)) });
    return () => c.stop();
  }, [valor, quieto]);
  return <>{quieto ? valor : visto}</>;
}

export function SaludoApp({ nombre, categoria }: { nombre: string | null; categoria?: EstadoNivel }) {
  const hora = new Date().getHours();
  const saludo = hora < 12 ? "Buenos días" : hora < 20 ? "Buenas tardes" : "Buenas noches";
  const primero = nombre?.trim().split(/\s+/)[0] ?? "";
  // Muchas fichas vienen escritas en mayúsculas desde el mesón.
  const corto = primero ? primero.charAt(0).toUpperCase() + primero.slice(1).toLowerCase() : "";
  const actual = NIVELES.findIndex((n) => n.id === categoria?.nivel.id);
  return (
    <header className="app-saludo">
      <h1>{corto ? `${saludo}, ${corto}` : saludo}</h1>
      {/* El espacio existe desde el principio: la categoría llega después y no
          tiene que empujar lo de abajo. */}
      <div className="app-categoria" style={categoria && ({ "--nivel": COLOR_NIVEL[categoria.nivel.id] } as React.CSSProperties)}>
        {categoria && (
          <>
            <p>Categoría {categoria.nivel.nombre}</p>
            <ol>
              {NIVELES.map((n, i) => (
                <li key={n.id} className={i === actual ? "actual" : undefined} aria-current={i === actual ? "step" : undefined}>
                  {/* Cada tramo se llena con lo avanzado hacia la categoría siguiente. */}
                  <span aria-hidden>
                    <i style={{ width: `${i < actual ? 100 : i === actual ? Math.max(8, categoria.avance * 100) : 0}%` }} />
                  </span>
                  {n.nombre}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </header>
  );
}

/** Lavados que quedan del período, en grande y con un tramo por lavado. */
export function LavadosApp({ usados, incluidos, reponeEl }: { usados: number; incluidos: number; reponeEl: string }) {
  const quedan = Math.max(0, incluidos - usados);
  return (
    <div className="app-lavados">
      <p className="app-lavados-cifra">
        <strong>
          <Numero valor={quedan} />
        </strong>
        <span>
          {quedan === 1 ? "lavado te queda" : "lavados te quedan"}
          <small>de {incluidos} en este período</small>
        </span>
      </p>
      <div className="app-lavados-barra" aria-hidden>
        {Array.from({ length: incluidos }, (_, i) => (
          <span key={i} className={i < quedan ? "on" : undefined} />
        ))}
      </div>
      <p className="app-lavados-pie">
        {quedan === 0 ? `Vuelves a tener ${incluidos} el ${fmtFecha(reponeEl)}` : `Se reponen el ${fmtFecha(reponeEl)}`}
      </p>
    </div>
  );
}

export type Pestana = "inicio" | "comprar" | "tickets" | "invita" | "cuenta";

const PESTANAS: { id: Pestana; nombre: string; Icono: LucideIcon }[] = [
  { id: "inicio", nombre: "Inicio", Icono: House },
  { id: "comprar", nombre: "Comprar", Icono: ShoppingBag },
  { id: "tickets", nombre: "Tickets y Descuentos", Icono: Ticket },
  { id: "invita", nombre: "Invita", Icono: Gift },
  { id: "cuenta", nombre: "Cuenta", Icono: UserRound },
];

export function BarraPestanas({ actual, onCambiar }: { actual: Pestana; onCambiar: (p: Pestana) => void }) {
  const quieto = useReducedMotion();
  return (
    <nav className="app-tabs-barra" aria-label="Secciones">
      {PESTANAS.map(({ id, nombre, Icono }) => (
        <button
          key={id}
          type="button"
          className={id === actual ? "on" : undefined}
          aria-current={id === actual ? "page" : undefined}
          onClick={() => onCambiar(id)}
        >
          {id === actual && (
            <motion.span layoutId="app-tab-activa" className="app-tab-activa" transition={{ duration: quieto ? 0 : 0.35, ease: SUAVE }} />
          )}
          <Icono size={21} strokeWidth={1.9} aria-hidden />
          {nombre}
        </button>
      ))}
    </nav>
  );
}
