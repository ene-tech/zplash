"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { CATEGORIA_DETAILING, fmtCLP } from "@/lib/helpers";
import { NO_ESTA, VEHICULO_VACIO } from "@/lib/vehiculos";
import SelectorVehiculo from "./SelectorVehiculo";
import type { PreciosPublicos } from "./types";

const ALT_BANNER_CHASIS =
  "Chasis de una camioneta en el elevador: a la izquierda antes, con barro y tierra; a la derecha después del Lavado de Chasis con Ducha Grafitada, negro y limpio";

// Tarjetas que son enlaces (desde 18-dic-2026 llevan directo a la agenda, sin
// la ventana intermedia): sin subrayado y con el color de la tarjeta.
const ESTILO_ENLACE = { display: "block", textDecoration: "none" } as const;

function CotizadorPorAuto({ servicio }: { servicio: PreciosPublicos["servicios"][number] }) {
  const [vehiculo, setVehiculo] = useState(VEHICULO_VACIO);
  const { marca, modelo, tamano } = vehiculo;
  // Con el modelo basta: el tamaño solo viaja si el auto no está en la lista.
  const query = new URLSearchParams(modelo === NO_ESTA ? { marca, tamano: tamano ?? "" } : { marca, modelo });
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <h3 style={{ marginBottom: 14 }}>{servicio.nombre}: elige tu auto y ve el precio</h3>
      <SelectorVehiculo valor={vehiculo} onChange={setVehiculo} precios={servicio.preciosTamano!} />
      {tamano && (
        <Link
          href={`/servicios/${servicio.id}?${query}`}
          className="btn"
          style={{ marginTop: 14, display: "flex", justifyContent: "center", textDecoration: "none" }}
        >
          Agendar hora gratis
        </Link>
      )}
    </div>
  );
}

export default function DetailingTab({ precios }: { precios: PreciosPublicos | null }) {
  // La tabla `servicios` no tiene orden propio (getPreciosPublicos la lee sin
  // ORDER BY), así que el orden de categorías queda a merced de cómo haya
  // quedado la fila en la base. Lavado Completo Detailing va siempre primero
  // porque es el servicio principal de esta sección; el resto conserva el
  // orden en que aparece.
  const categorias = Array.from(new Set((precios?.servicios ?? []).map((s) => s.categoria || "Otros"))).sort((a, b) =>
    a === CATEGORIA_DETAILING ? -1 : b === CATEGORIA_DETAILING ? 1 : 0
  );

  return (
    <div>
      <h2 className="section-title">Lavado de chasis</h2>

      {/* Antes (izquierda) y después (derecha) de la misma camioneta, fotos
          del local (Pictures/Chasis Wayron, 28-nov-2026) con la resolución
          subida con Gemini. El "después" además está retocado con Gemini
          (escapes sin óxido, seco y lubricado) por decisión del dueño: por eso
          el pie dice "imagen referencial" y no "fotos reales". El "después"
          negro es con la Ducha Grafitada (adicional): el pie lo nombra. */}
      {/* Celular: el auto completo (casi cuadrado). Escritorio: recorte ancho
          tipo banner, centrado en motor y escapes. */}
      <figure className="mx-0 mt-0 mb-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <Image
          src="/servicios/chasis-antes-despues-v2.jpg"
          alt={ALT_BANNER_CHASIS}
          width={1808}
          height={1613}
          sizes="100vw"
          className="block h-auto w-full md:hidden"
        />
        <Image
          src="/servicios/chasis-antes-despues-ancho.jpg"
          alt={ALT_BANNER_CHASIS}
          width={2408}
          height={1104}
          sizes="(min-width: 1280px) 1240px, 100vw"
          className="hidden h-auto w-full md:block"
        />
        <figcaption className="px-4 py-3 text-center text-sm text-neutral-600">
          <span className="font-semibold text-neutral-900">Antes y después:</span> Lavado de Chasis + Ducha Grafitada ·
          imagen referencial
        </figcaption>
      </figure>

      {!precios ? (
        <div className="empty">Cargando servicios...</div>
      ) : (
        categorias.map((cat) => {
          const servicios = precios.servicios.filter((s) => (s.categoria || "Otros") === cat);
          // Desde 19-dic-2026 se elige marca y modelo y sale el precio, en vez
          // de mostrar los precios por tamaño (pedido del dueño).
          const porTamano = servicios.filter((s) => s.preciosTamano);
          const planos = servicios.filter((s) => !s.preciosTamano);
          return (
            <div key={cat} style={{ marginBottom: 22 }}>
              {/* Con una sola categoría (hoy solo queda el chasis) el título de
                  la sección ya la nombra; repetirla debajo sobra. */}
              {categorias.length > 1 && <h3 style={{ marginBottom: 12 }}>{cat}</h3>}
              {porTamano.map((s) => (
                <CotizadorPorAuto key={s.id} servicio={s} />
              ))}
              {planos.length > 0 && (
                <div className="service-grid servicios-chasis">
                  {planos.map((s) => (
                    <Link href={`/servicios/${s.id}`} className="service-btn" key={s.id} style={ESTILO_ENLACE}>
                      <div className="nombre">{s.nombre}</div>
                      <div className="precio">{fmtCLP(s.precio)}</div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
