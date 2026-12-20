import Link from "next/link";
import { ADICIONALES_AGENDA_WEB } from "@/lib/agendaWeb";
import { CATEGORIA_DETAILING, fmtCLP } from "@/lib/helpers";
import BannerChasis from "./BannerChasis";
import type { PreciosPublicos } from "./types";

// Tarjetas que son enlaces (desde 18-dic-2026 llevan directo a la agenda, sin
// la ventana intermedia): sin subrayado y con el color de la tarjeta.
const ESTILO_ENLACE = { display: "block", textDecoration: "none" } as const;

// Se suman dentro de la página de otro servicio: acá no van con botón propio.
const SUMABLES = new Set(Object.values(ADICIONALES_AGENDA_WEB).flat());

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

      <BannerChasis servicios={precios?.servicios ?? []} />

      {!precios ? (
        <div className="empty">Cargando servicios...</div>
      ) : (
        categorias.map((cat) => {
          const servicios = precios.servicios.filter((s) => (s.categoria || "Otros") === cat);
          // El precio depende del auto, que se elige en la página de agenda: acá
          // va solo el botón que lleva a ella (pedido del dueño, 19-dic-2026).
          const porTamano = servicios.filter((s) => s.preciosTamano && !SUMABLES.has(s.id));
          const planos = servicios.filter((s) => !s.preciosTamano);
          return (
            <div key={cat} style={{ marginBottom: 22 }}>
              {/* Con una sola categoría (hoy solo queda el chasis) el título de
                  la sección ya la nombra; repetirla debajo sobra. */}
              {categorias.length > 1 && <h3 style={{ marginBottom: 12 }}>{cat}</h3>}
              {porTamano.map((s) => (
                <Link
                  key={s.id}
                  href={`/servicios/${s.id}`}
                  className="btn"
                  style={{ display: "block", maxWidth: 420, margin: "0 auto 20px", textAlign: "center", textDecoration: "none", fontSize: 16 }}
                >
                  Agendar Hora
                </Link>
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
