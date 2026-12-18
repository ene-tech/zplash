"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAppData } from "@/context/AppContext";
import { listarComunicacionesCliente } from "@/lib/serverActions";
import { ETIQUETA_ETAPA, construirRecorrido, fmtFecha, fmtHora, formatTelefono } from "@/lib/helpers";
import type { ComunicacionesCliente, EventoRecorrido } from "@/lib/helpers";
import type { Cliente } from "@/types";

const ICONO: Record<EventoRecorrido["tipo"], string> = {
  ingreso: "🚗",
  venta: "💲",
  cobro: "💳",
  correo: "✉️",
  whatsapp: "💬",
  sms: "📱",
};

// Nombre del medio, visible en cada mensaje: con los tres mezclados, el ícono
// solo no alcanza para leer rápido por dónde salió cada cosa.
const MEDIO: Partial<Record<EventoRecorrido["tipo"], string>> = {
  correo: "Correo",
  sms: "SMS",
  whatsapp: "WhatsApp",
};
const MEDIOS = ["correo", "sms", "whatsapp"] as const;
type Medio = (typeof MEDIOS)[number];

const COLOR_ESTADO: Record<EventoRecorrido["estado"], string> = {
  ok: "var(--green)",
  error: "var(--red)",
  neutro: "var(--gold)",
};

// Lo que le pasó al auto y a su plata (recorrido) va aparte de lo que le
// dijimos (comunicaciones): mezclado en una sola lista, un cliente con muchos
// mensajes tapaba las pasadas y los cobros, que es lo que se mira primero.
const TIPO_COMUNICACION = new Set<EventoRecorrido["tipo"]>(MEDIOS);

const VACIO: ComunicacionesCliente = { correos: [], whatsapp: [], cobros: [], sms: [] };

// La ficha monta este componente dos veces (una por pestaña) y las dos piden
// lo mismo: se comparte el pedido solo mientras está en vuelo. Terminado, el
// siguiente vuelve al servidor (un mensaje recién enviado tiene que aparecer).
const pedidos = new Map<string, Promise<ComunicacionesCliente>>();
// `email` no viaja (el servidor lo lee de la ficha): solo cuenta para volver
// a pedir cuando cambia el correo de la ficha.
function pedirComunicaciones(clienteId: string, telefono: string | undefined, patente: string, email: string | undefined) {
  const clave = `${clienteId}|${telefono ?? ""}|${patente}|${email ?? ""}`;
  const enCurso = pedidos.get(clave);
  if (enCurso) return enCurso;
  const pedido = listarComunicacionesCliente(clienteId, telefono, patente);
  pedidos.set(clave, pedido);
  const soltar = () => pedidos.delete(clave);
  pedido.then(soltar, soltar);
  return pedido;
}

/**
 * La línea de tiempo del cliente dentro de su ficha, en dos bloques: lo que
 * hizo (pasadas, compras, cobros) y lo que se le dijo (correos, SMS y WhatsApp),
 * cada uno agrupado por la etapa en la que estaba en ese momento. Responde la
 * pregunta que ninguna de las pantallas por canal (Historial Correo, Historial
 * WhatsApp, Mensajes) puede responder sola: qué le fue pasando a ESTE cliente
 * y qué le fuimos diciendo.
 */
export function RecorridoCliente({
  cliente,
  mostrar = "ambos",
}: {
  cliente: Cliente;
  // La ficha separa los dos bloques en pestañas distintas (pagos e
  // historial / contacto y mensajería).
  mostrar?: "recorrido" | "comunicaciones" | "ambos";
}) {
  const { data, loadingHistorial } = useAppData();
  // De qué cliente son los datos guardados: así "¿está cargando?" se deriva
  // (lo guardado no es de este cliente) en vez de mantenerse en un flag que
  // el efecto tenga que prender a mano en cada cambio de ficha.
  const [cargado, setCargado] = useState<{ clienteId: string; comunicaciones: ComunicacionesCliente } | null>(null);
  const cargando = cargado?.clienteId !== cliente.id;

  useEffect(() => {
    let cancelado = false;
    const clienteId = cliente.id;
    pedirComunicaciones(clienteId, formatTelefono(cliente.telefono) || undefined, cliente.patente, cliente.email || undefined)
      .then((comunicaciones) => {
        if (!cancelado) setCargado({ clienteId, comunicaciones });
      })
      .catch(() => {
        if (!cancelado) setCargado({ clienteId, comunicaciones: VACIO });
      });
    return () => {
      cancelado = true;
    };
  }, [cliente.id, cliente.telefono, cliente.patente, cliente.email]);

  const eventos = useMemo(
    () =>
      construirRecorrido({
        clienteId: cliente.id,
        ventas: data.ventas,
        ingresos: data.ingresos,
        comunicaciones: cargando || !cargado ? VACIO : cargado.comunicaciones,
      }),
    [cliente.id, data.ventas, data.ingresos, cargando, cargado]
  );

  return (
    <>
      {/* Los cobros salen de listarComunicacionesCliente y las pasadas/ventas
          de la oleada "historial", así que el recorrido espera a las dos. */}
      {mostrar !== "comunicaciones" && (
        <Bloque
          titulo={mostrar === "recorrido" ? "Ingresos, compras y cobros" : "Recorrido"}
          eventos={eventos.filter((e) => !TIPO_COMUNICACION.has(e.tipo))}
          cargando={cargando || loadingHistorial}
          vacio="Todavía no hay pasadas, compras ni cobros de este cliente."
        />
      )}
      {mostrar !== "recorrido" && (
        <BloqueComunicaciones
          key={cliente.id}
          eventos={eventos.filter((e) => TIPO_COMUNICACION.has(e.tipo))}
          cargando={cargando}
        />
      )}
    </>
  );
}

// Correo, SMS y WhatsApp juntos (lo más nuevo primero), con un filtro por
// medio que dice cuántos hay de cada uno.
function BloqueComunicaciones({ eventos, cargando }: { eventos: EventoRecorrido[]; cargando: boolean }) {
  const [medio, setMedio] = useState<Medio | "todos">("todos");
  const cuenta = (m: Medio) => eventos.filter((e) => e.tipo === m).length;
  const visibles = medio === "todos" ? eventos : eventos.filter((e) => e.tipo === medio);
  const opciones: { id: Medio | "todos"; label: string; n: number }[] = [
    { id: "todos", label: "Todos", n: eventos.length },
    ...MEDIOS.map((m) => ({ id: m, label: MEDIO[m] ?? m, n: cuenta(m) })),
  ];
  return (
    <Bloque
      titulo="Comunicaciones"
      eventos={visibles}
      cargando={cargando}
      vacio={
        medio === "todos" ? "Todavía no se le mandó ningún correo, SMS ni WhatsApp." : `No hay mensajes por ${MEDIO[medio]}.`
      }
      extra={
        !cargando &&
        eventos.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por medio">
            {opciones.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={medio === o.id}
                onClick={() => setMedio(o.id)}
                className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                  medio === o.id
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {o.label} ({o.n})
              </button>
            ))}
          </div>
        )
      }
    />
  );
}

function Bloque({
  titulo,
  eventos,
  cargando,
  vacio,
  extra,
}: {
  titulo: string;
  eventos: EventoRecorrido[];
  cargando: boolean;
  vacio: string;
  extra?: ReactNode;
}) {
  return (
    <div className="border-t border-border pt-3.5">
      <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{titulo}</div>
      {extra}

      {cargando ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : eventos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{vacio}</p>
      ) : (
        <ol className="space-y-1">
          {eventos.map((e, i) => {
            // Encabezado de etapa cada vez que cambia respecto del evento
            // anterior (van de más nuevo a más viejo): así se lee de un
            // vistazo qué pasó mientras estaba por vencer, qué mientras
            // estaba vencido, etc.
            const abreEtapa = i === 0 || eventos[i - 1].etapa !== e.etapa;
            return (
              <li key={e.id}>
                {abreEtapa && (
                  <div className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:mt-0">
                    {ETIQUETA_ETAPA[e.etapa]}
                  </div>
                )}
                <div className="flex gap-2.5 border-l-2 py-1 pl-2.5 text-sm" style={{ borderColor: COLOR_ESTADO[e.estado] }}>
                  <span aria-hidden className="shrink-0">
                    {ICONO[e.tipo]}
                  </span>
                  <span className="w-28 shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                    {fmtFecha(e.fecha)} {fmtHora(e.fecha)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="break-words">
                      {MEDIO[e.tipo] && (
                        <span className="mr-1.5 rounded bg-muted px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {MEDIO[e.tipo]}
                        </span>
                      )}
                      {e.tipo === "whatsapp" && (
                        <span className="mr-1 text-muted-foreground">{e.direccion === "entrante" ? "←" : "→"}</span>
                      )}
                      {e.titulo}
                    </span>
                    {e.detalle && <span className="block text-xs text-muted-foreground">{e.detalle}</span>}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
