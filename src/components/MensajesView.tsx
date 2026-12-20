"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/context/AppContext";
import Topbar from "@/components/Topbar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent, BubbleGroup } from "@/components/ui/bubble";
import { FichaClienteChat } from "@/components/mensajes/FichaClienteChat";
import { ChipEtiqueta, EtiquetasChat } from "@/components/mensajes/EtiquetasChat";
import { BotonCopiar } from "@/components/ui/boton-copiar";
import { enviarMensajeManual, guardarEtiquetas, listarConversaciones, listarMensajes, marcarLeida, probarPushGerencia } from "@/lib/serverActions";
import { fmtFecha, fmtHora, formatTelefono, indexarClientesPorTelefono } from "@/lib/helpers";
import { usePushSubscription } from "@/hooks/usePushSubscription";
import type { Cliente, ConversacionWhatsapp, MensajeWhatsapp } from "@/types";
import { ArrowLeft, Bell, MessageCircle, Send } from "lucide-react";

const NOMBRE_ADJUNTO: Record<string, string> = { image: "Foto", sticker: "Sticker", audio: "Audio", video: "Video", document: "Documento" };

// Lo que no es texto llega guardado como "[tipo:id]" (ver textoNoTexto en
// @/app/api/whatsapp/route) y las plantillas como "[Plantilla: nombre]",
// porque Meta no devuelve el texto final; se muestra el cuerpo de la
// plantilla de Web Settings, con las {{variables}} sin rellenar. Los
// mensajes anteriores al 1-oct-2026 quedaron como "[image]" sin id.
function ContenidoMensaje({ texto, plantillas }: { texto: string; plantillas: Map<string, string> }) {
  const plantilla = /^\[Plantilla: (.+)\]$/.exec(texto)?.[1];
  if (plantilla) {
    const cuerpo = plantillas.get(plantilla);
    return (
      <>
        <span className="block text-[10px] uppercase tracking-wide opacity-70">Plantilla · {plantilla}</span>
        {cuerpo ?? texto}
      </>
    );
  }
  const adjunto = /^\[(image|sticker|audio|video|document|reaction)(?::([^\]]*))?\]\n?([\s\S]*)$/.exec(texto);
  if (!adjunto) return <>{texto}</>;
  const [, tipo, ref, pie] = adjunto;
  if (tipo === "reaction") return <span className="text-2xl">{ref || "Reacción"}</span>;
  const src = ref ? `/api/whatsapp/media/${ref}` : undefined;
  const nombre = NOMBRE_ADJUNTO[tipo] || tipo;
  return (
    <>
      {!src ? (
        <span className="italic opacity-70">{nombre} (no se guardó el archivo)</span>
      ) : tipo === "image" || tipo === "sticker" ? (
        <a href={src} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- viene de un proxy privado, no pasa por next/image */}
          <img src={src} alt={nombre} className={tipo === "sticker" ? "size-32" : "max-h-72 rounded-md"} />
        </a>
      ) : tipo === "audio" ? (
        <audio controls src={src} className="max-w-full" />
      ) : tipo === "video" ? (
        <video controls src={src} className="max-h-72 rounded-md" />
      ) : (
        <a href={src} target="_blank" rel="noopener noreferrer" className="underline">
          {nombre}
        </a>
      )}
      {pie && <span className="mt-1 block">{pie}</span>}
    </>
  );
}

function textoDiagnosticoPush(diag: Awaited<ReturnType<typeof probarPushGerencia>>): string {
  if (!diag.vapidConfigurado) return "Falta configurar VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY en Vercel (producción).";
  if (!diag.gerenciaExiste) return "No existe un perfil llamado exactamente \"Gerencia\" en la base de datos.";
  if (!diag.suscripciones) return "Gerencia no tiene ningún dispositivo con notificaciones activas todavía.";
  if (!diag.entregadoAlMenosUna) return "Se intentó enviar pero ningún dispositivo lo recibió (revisa los logs de Vercel).";
  return "Enviado — revisa si te llegó la notificación en este dispositivo.";
}

const INTERVALO_POLL_MS = 10000;
const VENTANA_24H_MS = 24 * 60 * 60 * 1000;

// Agrupa mensajes consecutivos de la misma direccion para dibujarlos como un
// bloque de burbujas con la hora solo en la ultima, igual que WhatsApp.
function agruparPorDireccion(mensajes: MensajeWhatsapp[]): MensajeWhatsapp[][] {
  return mensajes.reduce<MensajeWhatsapp[][]>((grupos, m) => {
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo[0].direccion === m.direccion) ultimo.push(m);
    else grupos.push([m]);
    return grupos;
  }, []);
}

function fueraDeVentana24h(mensajes: MensajeWhatsapp[]): boolean {
  const ultimoEntrante = [...mensajes].reverse().find((m) => m.direccion === "entrante");
  if (!ultimoEntrante) return true;
  return Date.now() - new Date(ultimoEntrante.creadoEn).getTime() > VENTANA_24H_MS;
}

export default function MensajesView() {
  const { data, ui, patchUi, logout } = useApp();
  const esGerencia = ui.perfilActual?.nombre === "Gerencia";
  const { estado: estadoPush, activar: activarPush } = usePushSubscription("/api/perfiles/push/suscribir");
  const [probandoPush, setProbandoPush] = useState(false);
  const [resultadoPrueba, setResultadoPrueba] = useState<string | null>(null);
  const [conversaciones, setConversaciones] = useState<ConversacionWhatsapp[]>([]);
  // Arranca en la conversación que pidió quien navegó hasta acá (ver
  // conversacionWhatsappSeleccionada en @/types/ui): el embudo abre el chat de
  // un prospecto directo, sin que haya que buscarlo en la lista.
  const [seleccionada, setSeleccionada] = useState<string | null>(ui.conversacionWhatsappSeleccionada);
  const [mensajes, setMensajes] = useState<MensajeWhatsapp[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // La conversacion solo guarda clienteId cuando nace (o cuando el flujo de
  // registro del bot la enlaza): si la ficha se creo despues, ese enlace queda
  // nulo para siempre. Por eso el dueno se resuelve por telefono, la misma
  // llave que usa el router del bot (existeClienteConTelefono), y clienteId
  // queda como respaldo para el caso raro de una ficha con OTRO numero.
  // Indices y no un find por fila: la lista se repinta con cada poll (10s) y
  // son 2000+ clientes.
  const clientesPorTelefono = useMemo(() => indexarClientesPorTelefono(data.clientes), [data.clientes]);
  const clientesPorId = useMemo(() => new Map(data.clientes.map((c) => [c.id, c])), [data.clientes]);
  const plantillasPorNombre = useMemo(
    () => new Map(data.plantillasWhatsapp.filter((p) => p.metaNombre).map((p) => [p.metaNombre!, p.mensaje])),
    [data.plantillasWhatsapp]
  );
  const fichasDe = (c: ConversacionWhatsapp): Cliente[] => {
    const porTelefono = clientesPorTelefono.get(formatTelefono(c.telefono)) ?? [];
    if (porTelefono.length) return porTelefono;
    const enlazada = c.clienteId ? clientesPorId.get(c.clienteId) : undefined;
    return enlazada ? [enlazada] : [];
  };

  useEffect(() => {
    let cancelado = false;
    // Con la pestaña oculta no se consulta (son todas las conversaciones, cada
    // 10 s); al volver se pone al día en el momento. Sin red, queda lo último.
    const cargar = async () => {
      if (document.hidden) return;
      const rows = await listarConversaciones().catch(() => null);
      if (!cancelado && rows) setConversaciones(rows);
    };
    cargar();
    const id = setInterval(cargar, INTERVALO_POLL_MS);
    document.addEventListener("visibilitychange", cargar);
    return () => {
      cancelado = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", cargar);
    };
  }, []);

  useEffect(() => {
    if (!seleccionada) return;
    let cancelado = false;
    const cargar = async () => {
      if (document.hidden) return;
      const rows = await listarMensajes(seleccionada).catch(() => null);
      if (!cancelado && rows) setMensajes(rows);
    };
    cargar();
    marcarLeida(seleccionada);
    const id = setInterval(cargar, INTERVALO_POLL_MS);
    document.addEventListener("visibilitychange", cargar);
    return () => {
      cancelado = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", cargar);
    };
  }, [seleccionada]);

  // El poll de 10s reemplaza `mensajes` aunque no haya nada nuevo: bajar al
  // fondo solo si el usuario ya estaba abajo, para no arrancarlo de donde está
  // leyendo cuando hace scroll hacia arriba.
  const pegadoAbajo = useRef(true);
  useEffect(() => {
    pegadoAbajo.current = true;
  }, [seleccionada]);
  const alHacerScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    pegadoAbajo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  useEffect(() => {
    if (!pegadoAbajo.current) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [mensajes]);

  const conversacionActual = conversaciones.find((c) => c.id === seleccionada);
  const fichasActuales = conversacionActual ? fichasDe(conversacionActual) : [];
  const clienteActual = fichasActuales[0];
  const puedeEnviarLibre = !fueraDeVentana24h(mensajes);

  const sugerenciasEtiquetas = useMemo(
    () => [...new Set(conversaciones.flatMap((c) => c.etiquetas))].sort((a, b) => a.localeCompare(b)),
    [conversaciones]
  );

  const cambiarEtiquetas = async (conversacionId: string, etiquetas: string[]) => {
    const fijar = (lista: string[]) =>
      setConversaciones((prev) => prev.map((x) => (x.id === conversacionId ? { ...x, etiquetas: lista } : x)));
    fijar(etiquetas);
    const guardadas = await guardarEtiquetas(conversacionId, etiquetas);
    if (guardadas) fijar(guardadas);
  };

  const seleccionar = (c: ConversacionWhatsapp) => {
    setSeleccionada(c.id);
    setConversaciones((prev) => prev.map((x) => (x.id === c.id ? { ...x, noLeidos: 0 } : x)));
  };

  const enviar = async () => {
    if (!conversacionActual || !texto.trim() || enviando) return;
    setEnviando(true);
    const ok = await enviarMensajeManual(conversacionActual.id, conversacionActual.telefono, texto);
    if (ok) {
      setTexto("");
      pegadoAbajo.current = true;
      const rows = await listarMensajes(conversacionActual.id);
      setMensajes(rows);
    }
    setEnviando(false);
  };

  const probarPush = async () => {
    setProbandoPush(true);
    setResultadoPrueba(null);
    const diag = await probarPushGerencia();
    setResultadoPrueba(textoDiagnosticoPush(diag));
    setProbandoPush(false);
  };

  return (
    <>
      <Topbar mode={`Mensajes WhatsApp · ${ui.perfilActual?.nombre || ""}`} onLogout={() => logout()} onBack={() => patchUi({ view: "hub" })} />
      <div className="content">
        {esGerencia && (estadoPush === "inactivo" || estadoPush === "error") && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Bell size={16} />
              Activa las notificaciones para enterarte al instante cuando un cliente pida hablar con una persona.
              {estadoPush === "error" && <span className="text-destructive"> No pudimos activarlas, intenta de nuevo.</span>}
            </span>
            <Button variant="outline" size="sm" onClick={activarPush}>
              Activar notificaciones
            </Button>
          </div>
        )}
        {esGerencia && estadoPush === "activo" && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Bell size={16} />
              {resultadoPrueba || "Notificaciones activas en este dispositivo."}
            </span>
            <Button variant="outline" size="sm" onClick={probarPush} disabled={probandoPush}>
              {probandoPush ? "Probando..." : "Probar notificación"}
            </Button>
          </div>
        )}
        <div className="flex h-[calc(100vh-56px)] overflow-hidden rounded-lg border border-border">
          <div
            className={`w-full shrink-0 overflow-y-auto border-r border-border md:block md:w-72 ${
              seleccionada ? "hidden" : "block"
            }`}
          >
            {conversaciones.length === 0 && (
              <div className="p-4 text-sm text-muted-foreground">Sin conversaciones todavía.</div>
            )}
            {conversaciones.map((c) => {
              const cliente = fichasDe(c)[0];
              const nombre = cliente?.nombre || c.nombreContacto || c.telefono;
              return (
                <button
                  key={c.id}
                  onClick={() => seleccionar(c)}
                  className={`flex w-full flex-col gap-0.5 border-b border-border px-3 py-2.5 text-left transition-colors hover:bg-muted ${
                    seleccionada === c.id ? "bg-muted" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{nombre}</span>
                    {c.noLeidos > 0 && <Badge>{c.noLeidos}</Badge>}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">{cliente?.patente || c.telefono}</span>
                    <span className="shrink-0">{fmtHora(c.ultimoMensajeEn)}</span>
                  </div>
                  {c.etiquetas.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {c.etiquetas.map((e) => (
                        <ChipEtiqueta key={e} etiqueta={e} />
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className={`flex-1 flex-col md:flex ${seleccionada ? "flex" : "hidden"}`}>
            {!conversacionActual ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
                <MessageCircle size={32} />
                <span>Selecciona una conversación</span>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
                  <button
                    onClick={() => setSeleccionada(null)}
                    className="-ml-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-muted md:hidden"
                    aria-label="Volver a conversaciones"
                  >
                    <ArrowLeft size={18} />
                  </button>
                  <div className="min-w-0">
                    <div className="truncate font-medium">{clienteActual?.nombre || conversacionActual.nombreContacto || conversacionActual.telefono}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {clienteActual?.patente ? <span>{clienteActual.patente}</span> : null}
                      <a
                        href={`https://wa.me/${conversacionActual.telefono.replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-base font-medium tabular-nums text-foreground underline decoration-dotted"
                        title="Abrir chat en WhatsApp Business"
                      >
                        {conversacionActual.telefono}
                      </a>
                      <BotonCopiar texto={conversacionActual.telefono} />
                    </div>
                    <div className="mt-1">
                      <EtiquetasChat
                        etiquetas={conversacionActual.etiquetas}
                        sugerencias={sugerenciasEtiquetas}
                        onCambiar={(etiquetas) => cambiarEtiquetas(conversacionActual.id, etiquetas)}
                      />
                    </div>
                  </div>
                </div>

                <div ref={scrollRef} onScroll={alHacerScroll} className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
                  {agruparPorDireccion(mensajes).map((grupo) => {
                    const saliente = grupo[0].direccion === "saliente";
                    return (
                      <BubbleGroup key={grupo[0].id}>
                        {grupo.map((m, i) => {
                          const fallido = saliente && m.estado === "fallido";
                          return (
                            <Bubble
                              key={m.id}
                              align={saliente ? "end" : "start"}
                              variant={fallido ? "destructive" : saliente ? "default" : "muted"}
                            >
                              <BubbleContent className="whitespace-pre-wrap">
                                <ContenidoMensaje texto={m.texto} plantillas={plantillasPorNombre} />
                              </BubbleContent>
                              {i === grupo.length - 1 && (
                                <span
                                  className="px-1 text-[10px] text-muted-foreground group-data-[align=end]/bubble:self-end"
                                  title={fallido ? m.error : undefined}
                                >
                                  {fmtFecha(m.creadoEn)} {fmtHora(m.creadoEn)}
                                  {fallido && " · Error"}
                                </span>
                              )}
                            </Bubble>
                          );
                        })}
                      </BubbleGroup>
                    );
                  })}
                </div>

                <div className="shrink-0 border-t border-border p-3">
                  {!puedeEnviarLibre && (
                    <div className="mb-2 text-xs text-muted-foreground">
                      Pasaron más de 24h desde el último mensaje del cliente — WhatsApp solo permite responder con una plantilla aprobada.
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <Textarea
                      value={texto}
                      onChange={(e) => setTexto(e.target.value)}
                      placeholder="Escribe un mensaje..."
                      disabled={!puedeEnviarLibre || enviando}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          enviar();
                        }
                      }}
                    />
                    <Button onClick={enviar} disabled={!puedeEnviarLibre || !texto.trim() || enviando} size="icon">
                      <Send size={16} />
                    </Button>
                  </div>
                </div>

                <FichaClienteChat key={conversacionActual.id} conversacion={conversacionActual} fichas={fichasActuales} />
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
