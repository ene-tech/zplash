"use client";

import { Check, Gift } from "lucide-react";
import Image, { getImageProps } from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtCLP, ivaDeBruto, netoDeBruto } from "@/lib/helpers";
import { textoDuracion } from "@/lib/agendaWeb";
import { NO_ESTA, type VehiculoElegido } from "@/lib/vehiculos";
import { TAMANO_DESCRIPCION, type TamanoVehiculo } from "@/types";
import EnlaceInicio from "@/components/cliente/EnlaceInicio";
import SelectorVehiculo from "@/components/cliente/SelectorVehiculo";
import { DatosReserva, ElegirDiaHora, ErrorAgenda, fechaLarga, NotaReservada } from "./partes";
import PagarOnline from "./PagarOnline";
import { useAgendarServicio } from "./useAgendarServicio";
import css from "./AgendarPorPantallas.module.css";

type Servicio = { id: string; nombre: string; precio: number; preciosTamano?: Record<TamanoVehiculo, number> };

const Puntos = ({ lista }: { lista: string[] }) => (
  <ul className={css.puntos}>
    {lista.map((p) => (
      <li key={p}>{p}</li>
    ))}
  </ul>
);

const Fila = ({ nombre, children }: { nombre: string; children: ReactNode }) => (
  <div>
    <dt>{nombre}</dt>
    <dd>{children}</dd>
  </div>
);

const Montos = ({ total }: { total: number }) => (
  <>
    <div className={css.corte}>
      <dt>Neto</dt>
      <dd>{fmtCLP(netoDeBruto(total))}</dd>
    </div>
    <Fila nombre="IVA (19%)">{fmtCLP(ivaDeBruto(total))}</Fila>
    <div className={css.total}>
      <dt>Total</dt>
      <dd>{fmtCLP(total)}</dd>
    </div>
  </>
);

/** Foto de fondo: vertical en el celular y ancha en escritorio. */
function Fondo({ alto, ancho }: { alto: string; ancho: string }) {
  const comun = { alt: "", sizes: "100vw", loading: "eager", fetchPriority: "high" } as const;
  const { srcSet: anchoSet } = getImageProps({ ...comun, src: ancho, width: 1920, height: 1072 }).props;
  const { alt, ...altoProps } = getImageProps({ ...comun, src: alto, width: 1080, height: 1935 }).props;
  return (
    <picture className={css.fondo}>
      <source media="(min-width: 768px)" srcSet={anchoSet} sizes="100vw" />
      <img {...altoProps} alt={alt} />
    </picture>
  );
}

/**
 * Servicio con precio según el auto, en tres pantallas sobre la foto del
 * servicio (pedido del dueño, 19-dic-2026): auto → tipo de servicio con el
 * total detallado → hora y datos. La reserva en sí vive en useAgendarServicio.
 */
export default function AgendarPorPantallas({
  servicio,
  precios,
  adicionales,
  vehiculoInicial,
  patenteInicial,
  bajada,
  puntos,
  regalo,
  fondo,
}: {
  servicio: Servicio;
  precios: Record<TamanoVehiculo, number>;
  /** Servicios que se pueden sumar a la misma hora (ADICIONALES_AGENDA_WEB). */
  adicionales: (Servicio & { puntos: string[]; producto?: { nombre: string; foto: string } })[];
  /** Auto ya elegido en la portada (?marca=&modelo=): se parte en la pantalla 2. */
  vehiculoInicial: VehiculoElegido;
  /** Patente ya elegida en Comprar de la app (?patente=, ver ChasisApp). */
  patenteInicial?: string;
  bajada: string;
  /** Qué incluye el servicio, en viñetas. */
  puntos: string[];
  /** Lo que se lleva gratis: se anuncia sobre el resumen final. */
  regalo?: string;
  fondo: { alto: string; ancho: string; pie?: string };
}) {
  const [vehiculo, setVehiculo] = useState(vehiculoInicial);
  const [sumados, setSumados] = useState<string[]>([]);
  const pasoInicial = vehiculoInicial.tamano ? 2 : 1;
  const [pasoPedido, setPasoPedido] = useState(pasoInicial);
  const { tamano } = vehiculo;
  // Sin auto no hay precio ni horas: con "atrás/adelante" del navegador se
  // podría caer en una pantalla que todavía no corresponde.
  const paso = tamano ? pasoPedido : 1;

  const extras = adicionales.filter((s) => sumados.includes(s.id));
  const nombreElegido = [servicio, ...extras].map((s) => s.nombre).join(" + ");
  const a = useAgendarServicio({
    servicioId: servicio.id,
    nombreServicio: nombreElegido,
    tamano,
    adicionalId: extras.map((s) => s.id).join(","),
    auto: vehiculo,
    patenteInicial,
  });
  const lista = !!a.reservada;
  const pasos = ["Tu auto", "Servicio", a.sinDatos ? "Hora" : "Hora y datos"];

  // Cada pantalla es una entrada del historial: el "atrás" del celular vuelve
  // a la pantalla anterior en vez de sacar al cliente de la página.
  useEffect(() => {
    // Al recargar, la entrada conserva el paso de antes pero el auto se perdió.
    window.history.replaceState({ ...window.history.state, paso: pasoInicial }, "");
    const alVolver = (e: PopStateEvent) => setPasoPedido(e.state?.paso ?? pasoInicial);
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
  }, [pasoInicial]);

  function irA(n: number) {
    window.history.pushState({ paso: n }, "");
    setPasoPedido(n);
  }

  // Al cambiar de pantalla se parte desde arriba y el lector anuncia el título.
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const vista = lista ? 4 : paso;
  const vistaAnterior = useRef(vista);
  useEffect(() => {
    if (vistaAnterior.current === vista) return;
    vistaAnterior.current = vista;
    window.scrollTo({ top: 0, behavior: "instant" });
    tituloRef.current?.focus({ preventScroll: true });
  }, [vista]);

  const precioDe = (s: Servicio) => (tamano && s.preciosTamano?.[tamano]) || s.precio;
  const precioBase = precioDe(servicio);
  const total = extras.reduce((suma, s) => suma + precioDe(s), precioBase);
  const nombreAuto =
    vehiculo.modelo === NO_ESTA
      ? [vehiculo.marca === NO_ESTA ? "" : vehiculo.marca, tamano && TAMANO_DESCRIPCION[tamano]].filter(Boolean).join(" · ")
      : `${vehiculo.marca} ${vehiculo.modelo}`;

  const titulo = lista ? "¡Tu hora quedó agendada!" : paso === 1 ? servicio.nombre : paso === 2 ? "Elige tu servicio" : "Elige tu hora";

  return (
    <main className={css.pantalla}>
      <Fondo alto={fondo.alto} ancho={fondo.ancho} />
      <div className={css.columna}>
        {!lista && (
          <ol className={css.pasos} aria-label="Pasos para agendar">
            {pasos.map((nombre, i) => {
              const n = i + 1;
              return (
                <li key={nombre} aria-current={n === paso ? "step" : undefined} data-hecho={n <= paso || undefined}>
                  {n < paso ? (
                    <button type="button" onClick={() => irA(n)} disabled={a.enviando}>
                      {nombre}
                    </button>
                  ) : (
                    <span>{nombre}</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <h1 ref={tituloRef} tabIndex={-1} className={css.titulo}>
          {titulo}
        </h1>
        {vista === 1 && <p className={css.bajada}>{bajada}</p>}

        <div className={`card ${css.panel}`} key={vista}>
          {vista === 1 && (
            <>
              <h2 className={css.pregunta}>¿Qué auto tienes?</h2>
              <SelectorVehiculo
                valor={vehiculo}
                precios={precios}
                onChange={(v) => {
                  a.setErr("");
                  setVehiculo(v);
                  // Sin esto, un "adelante" del navegador sin auto saltaría el resumen.
                  setPasoPedido(1);
                }}
              />
              <button type="button" className={`btn ${css.avanzar}`} disabled={!tamano || !precioBase} onClick={() => irA(2)}>
                Continuar
              </button>
            </>
          )}

          {vista === 2 && (
            <>
              <div className={css.opciones}>
                <div className={`${css.opcion} ${css.elegida}`}>
                  <Check className={css.incluido} aria-hidden />
                  <div>
                    <p className={css.opcionNombre}>{servicio.nombre}</p>
                    <Puntos lista={puntos} />
                    <p className={css.monto}>{fmtCLP(precioBase)}</p>
                  </div>
                </div>
                {adicionales.map((adicional) => (
                  <label key={adicional.id} className={`${css.opcion} ${css.sumable} ${sumados.includes(adicional.id) ? css.elegida : ""}`}>
                    <input
                      type="checkbox"
                      checked={sumados.includes(adicional.id)}
                      onChange={(e) => setSumados((ids) => (e.target.checked ? [...ids, adicional.id] : ids.filter((id) => id !== adicional.id)))}
                    />
                    <div>
                      <p className={css.opcionNombre}>Agregar {adicional.nombre}</p>
                      <div className={css.conEnvase}>
                        <div>
                          <Puntos lista={adicional.puntos} />
                          {adicional.producto && <p className={css.producto}>Aplicamos {adicional.producto.nombre}</p>}
                        </div>
                        {adicional.producto && (
                          <Image src={adicional.producto.foto} alt="" width={290} height={606} sizes="72px" className={css.envase} />
                        )}
                      </div>
                      <p className={css.monto}>+ {fmtCLP(precioDe(adicional))}</p>
                    </div>
                  </label>
                ))}
              </div>

              <h2 className={css.pregunta}>Resumen</h2>
              <dl className={css.resumen} aria-live="polite">
                <Fila nombre="Tu auto">{nombreAuto}</Fila>
                <Fila nombre="Servicio">{nombreElegido}</Fila>
                {/* Mientras carga, la agenda que hay es la de la opción anterior. */}
                {(a.agenda || a.cargando) && (
                  <Fila nombre="Duración">{a.cargando || !a.agenda ? "Calculando…" : `${textoDuracion(a.agenda.duracion)} aprox.`}</Fila>
                )}
                <Montos total={total} />
              </dl>
              <button type="button" className={`btn ${css.avanzar}`} onClick={() => irA(3)}>
                Agendar Hora
              </button>
              <p className={css.nota}>No pagas nada ahora: pagas en el local, con boleta o factura.</p>
            </>
          )}

          {vista === 3 && (
            <>
              <p className={css.elegido}>
                {nombreAuto} · {nombreElegido} · <strong>{fmtCLP(total)}</strong>
              </p>
              <ElegirDiaHora a={a} servicio={servicio.nombre} />
              {a.horaValida && (
                <div className={css.datos}>
                  <h2 className={css.pregunta}>{a.sinDatos ? "Confirma tu hora" : "Tus datos"}</h2>
                  <DatosReserva a={a} servicio={nombreElegido} />
                </div>
              )}
              <ErrorAgenda a={a} />
            </>
          )}

          {a.reservada && (
            <>
              {regalo && (
                <div className={css.regalo}>
                  <Gift aria-hidden />
                  <p>{regalo}</p>
                </div>
              )}
              <h2 className={css.pregunta}>Resumen</h2>
              <dl className={css.resumen}>
                <Fila nombre="Día">{fechaLarga(a.reservada.fecha)}</Fila>
                <Fila nombre="Hora">
                  {a.reservada.hora}
                  {a.reservada.termina && ` (listo cerca de las ${a.reservada.termina})`}
                </Fila>
                <Fila nombre="Dirección">Prieto Norte 71, Temuco</Fila>
                <Fila nombre="Tu auto">{nombreAuto}</Fila>
                <Fila nombre="Servicio">{a.reservada.servicio}</Fila>
                <Montos total={a.reservada.precio} />
              </dl>
              <NotaReservada reservada={a.reservada} />
              <PagarOnline reservada={a.reservada} />
              <EnlaceInicio className={`btn ghost ${css.avanzar}`}>Volver al inicio</EnlaceInicio>
            </>
          )}
        </div>

        {fondo.pie && <p className={css.pie}>{fondo.pie}</p>}
      </div>
    </main>
  );
}
