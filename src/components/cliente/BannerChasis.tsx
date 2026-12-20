import Image from "next/image";
import { ADICIONALES_AGENDA_WEB } from "@/lib/agendaWeb";
import { fmtCLP } from "@/lib/helpers";
import { SERVICIO_CONTENIDO } from "@/lib/servicioContenido";
import css from "./BannerChasis.module.css";
import type { PreciosPublicos } from "./types";

const ALT =
  "Chasis de una camioneta en el elevador, partido en diagonal: a la izquierda antes, con barro y tierra; a la derecha después del lavado de chasis, limpio";

const ORDEN = Object.keys(SERVICIO_CONTENIDO);

type Servicio = PreciosPublicos["servicios"][number];

/** Un solo monto, o "Desde X hasta Y" si cambia con el tamaño del auto. Lo que
 * se agrega a un lavado de chasis va con "+": no se vende solo. */
function textoPrecio({ id, precio, preciosTamano }: Servicio) {
  const montos = (preciosTamano ? Object.values(preciosTamano).map((m) => m || precio) : [precio]).filter((m) => m > 0);
  if (!montos.length) return null;
  const monto = (m: number) => `${id in ADICIONALES_AGENDA_WEB ? "" : "+"}${fmtCLP(m)}`;
  const min = Math.min(...montos);
  const max = Math.max(...montos);
  return min === max ? monto(min) : `Desde ${monto(min)} hasta ${monto(max)}`;
}

/** Antes y después del chasis con lo que hace cada servicio encima. Es la
 * misma camioneta en las fotos reales del local (Pictures/Chasis Wayron,
 * 28-nov-2026), con el entorno del mismo local (reja, letrero y calle) completado con
 * Gemini y la línea de escape del lado limpio retocada.
 * Sin pie de "imagen referencial" por pedido del dueño (20-dic-2026). */
export default function BannerChasis({ servicios }: { servicios: PreciosPublicos["servicios"] }) {
  // Solo los que están a la venta y tienen sus características escritas.
  const conPuntos = servicios
    .flatMap((s) => {
      const puntos = SERVICIO_CONTENIDO[s.id]?.puntos;
      return puntos ? [{ id: s.id, nombre: s.nombre, puntos, precio: textoPrecio(s) }] : [];
    })
    .sort((a, b) => ORDEN.indexOf(a.id) - ORDEN.indexOf(b.id));

  return (
    <figure className="mx-0 mt-0 mb-6 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
      <div className={css.banner}>
        <Image src="/servicios/chasis-diagonal-alto-v6.jpg" alt={ALT} width={1080} height={1935} sizes="100vw" className={`${css.foto} ${css.alta}`} />
        <Image
          src="/servicios/chasis-diagonal-ancho-v6.jpg"
          alt={ALT}
          width={2000}
          height={1116}
          sizes="(min-width: 1280px) 1240px, 100vw"
          className={`${css.foto} ${css.ancha}`}
        />
        <span className={`${css.rotulo} ${css.antes}`}>Antes</span>
        <span className={`${css.rotulo} ${css.despues}`}>Después</span>
        {conPuntos.length > 0 && (
          <div className={css.recuadros}>
            {conPuntos.map((s) => (
              <div key={s.id} className={css.servicio}>
                <h3>{s.nombre}</h3>
                <ul>
                  {s.puntos.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                {s.precio && <p className={css.precio}>{s.precio}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}