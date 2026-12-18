"use client";

import Image from "next/image";
import Link from "next/link";
import { CATEGORIA_DETAILING, fmtCLP } from "@/lib/helpers";
import { TAMANO_LABEL, TAMANO_DESCRIPCION, TAMANO_EJEMPLOS, type TamanoVehiculo } from "@/types";
import type { PreciosPublicos } from "./types";

// Tamaños agrupados de a dos en la tarjeta de precios (25-nov-2026): S/M y L/XL
const GRUPOS_TAMANO: TamanoVehiculo[][] = [
  ["s", "m"],
  ["l", "xl"],
];

const ALT_BANNER_CHASIS =
  "Chasis de una camioneta en el elevador: a la izquierda antes, con barro y tierra; a la derecha después del Lavado de Chasis con Ducha Grafitada, negro y limpio";

// Tarjetas que son enlaces (desde 18-dic-2026 llevan directo a la agenda, sin
// la ventana intermedia): sin subrayado y con el color de la tarjeta.
const ESTILO_ENLACE = { display: "block", textDecoration: "none" } as const;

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
          // Desde 25-nov-2026 los precios por tamaño se muestran todos de una,
          // sin pedir antes el tamaño del vehículo (pedido del dueño).
          const porTamano = servicios.filter((s) => s.preciosTamano);
          const planos = servicios.filter((s) => !s.preciosTamano);
          return (
            <div key={cat} style={{ marginBottom: 22 }}>
              {/* Con una sola categoría (hoy solo queda el chasis) el título de
                  la sección ya la nombra; repetirla debajo sobra. */}
              {categorias.length > 1 && <h3 style={{ marginBottom: 12 }}>{cat}</h3>}
              {porTamano.map((s) => (
                <div key={s.id} className="card" style={{ marginBottom: 12 }}>
                  <h3 className="tamano-titulo">{s.nombre}: precio según el tamaño de tu vehículo</h3>
                  <div className="tamano-grid">
                    {GRUPOS_TAMANO.map((grupo) => {
                      // Un tamaño sin precio cargado no cuenta; si el par no tiene ninguno, no se muestra
                      const precios = grupo.map((t) => s.preciosTamano![t]).filter((p) => typeof p === "number" && p > 0);
                      if (precios.length === 0) return null;
                      const precio = Math.min(...precios);
                      const label = grupo.map((t) => TAMANO_LABEL[t]).join(" / ");
                      // Va directo a la agenda con el tamaño ya marcado (el primero
                      // del par con precio; ahí se puede cambiar).
                      const tamano = grupo.find((t) => s.preciosTamano![t] === precio) ?? grupo[0];
                      return (
                        <Link
                          key={label}
                          href={`/servicios/${s.id}?tamano=${tamano}`}
                          className="tamano-btn"
                          style={ESTILO_ENLACE}
                        >
                          <div className="letra">{label}</div>
                          {/* Si algún día S y M (o L y XL) no cuestan lo mismo, se muestra el menor como "desde" */}
                          <div className="precio">
                            {precios.every((p) => p === precio) ? "" : "Desde "}
                            {fmtCLP(precio)}
                          </div>
                          {grupo.map((t) => (
                            <div key={t} style={{ marginBottom: 6 }}>
                              <div className="detalle">{TAMANO_DESCRIPCION[t]}</div>
                              <div className="ejemplos">{TAMANO_EJEMPLOS[t]}</div>
                            </div>
                          ))}
                          <div className="btn" style={{ marginTop: 10, width: "100%", display: "flex", justifyContent: "center", padding: "10px 8px", fontSize: 13, whiteSpace: "nowrap" }}>
                            Agendar hora gratis
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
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
