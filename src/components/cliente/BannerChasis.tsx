import Image from "next/image";
import { SERVICIO_CONTENIDO } from "@/lib/servicioContenido";
import css from "./BannerChasis.module.css";
import type { PreciosPublicos } from "./types";

const ALT =
  "Chasis de una camioneta en el elevador, partido en diagonal: a la izquierda antes, con barro y tierra; a la derecha después del lavado de chasis, limpio";

const ORDEN = Object.keys(SERVICIO_CONTENIDO);

/** Antes y después del chasis con lo que hace cada servicio encima. Es una sola
 * toma: el "después" de chasis-completo-* y el mismo auto con barro, hecho con
 * Gemini desde la foto real del "antes" (Pictures/Chasis Wayron, 28-nov-2026).
 * Por eso el pie dice "imagen referencial". */
export default function BannerChasis({ servicios }: { servicios: PreciosPublicos["servicios"] }) {
  // Solo los que están a la venta y tienen sus características escritas.
  const conPuntos = servicios
    .flatMap(({ id, nombre }) => {
      const puntos = SERVICIO_CONTENIDO[id]?.puntos;
      return puntos ? [{ id, nombre, puntos }] : [];
    })
    .sort((a, b) => ORDEN.indexOf(a.id) - ORDEN.indexOf(b.id));

  return (
    <figure className="mx-0 mt-0 mb-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
      <div className={css.banner}>
        <Image src="/servicios/chasis-diagonal-alto.jpg" alt={ALT} width={1080} height={1664} sizes="100vw" className={`${css.foto} ${css.alta}`} />
        <Image
          src="/servicios/chasis-diagonal-ancho.jpg"
          alt={ALT}
          width={2000}
          height={1116}
          sizes="(min-width: 1280px) 1240px, 100vw"
          className={`${css.foto} ${css.ancha}`}
        />
        <span className={`${css.rotulo} ${css.antes}`}>Antes</span>
        <span className={`${css.rotulo} ${css.despues}`}>Después</span>
        {conPuntos.length > 0 && (
          <div className={css.recuadro}>
            {conPuntos.map((s) => (
              <div key={s.id} className={css.servicio}>
                <h3>{s.nombre}</h3>
                <ul>
                  {s.puntos.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
      <figcaption className="px-4 py-3 text-center text-sm text-neutral-600">Imagen referencial</figcaption>
    </figure>
  );
}