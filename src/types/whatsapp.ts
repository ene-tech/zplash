export type DireccionMensajeWhatsapp = "entrante" | "saliente";
export type TipoMensajeWhatsapp = "texto" | "imagen" | "plantilla";
export type EstadoMensajeWhatsapp = "enviado" | "entregado" | "leido" | "fallido";

// Estado de un flujo conversacional de varios pasos en curso — ver
// manejarPasoRegistroDescuento (registro + descuento de primera vez, Opción
// 5), manejarPasoCambioPatente (invitado tras una consulta de patente
// exitosa) y manejarPasoPreciosTamano (Opción 1, pregunta el tamaño del
// vehículo antes de cotizar) en @/lib/whatsapp/router.
export interface FlowStateWhatsapp {
  tipo: "registro_descuento" | "cambio_patente" | "precios_tamano" | "opinion";
  paso: "nombre" | "patente" | "mail" | "nueva_patente" | "tamano" | "nota" | "comentario";
  nombre?: string;
  patente?: string;
  // Solo en tipo="opinion", paso="comentario": la fila de `opiniones` que ya
  // se creó con la nota, para completarle el comentario en el paso siguiente.
  opinionId?: string;
  // Solo en tipo="registro_descuento": "anuncio" si el flujo lo abrió un
  // anuncio Click-to-WhatsApp (ver iniciarDesdeAnuncio), para que el cupón
  // quede en su propio lote y se pueda medir la campaña.
  origen?: "anuncio";
}

// El `referral` que manda Meta en el primer mensaje de alguien que tocó un
// anuncio Click-to-WhatsApp. `source_id` es el id del anuncio (cruza con
// scripts/meta-ads-campanas.mts); `ctwa_clid` identifica el clic.
export interface ReferralAnuncioWhatsapp {
  source_url?: string;
  source_id?: string;
  source_type?: string;
  headline?: string;
  body?: string;
  media_type?: string;
  thumbnail_url?: string;
  video_url?: string;
  ctwa_clid?: string;
}

// Hilo de conversación con un número de WhatsApp — ver comentario en
// @/db/schema/whatsapp sobre el enlace opcional a Cliente.
export interface ConversacionWhatsapp {
  id: string;
  telefono: string;
  clienteId?: string;
  nombreContacto?: string;
  flowState?: FlowStateWhatsapp | null;
  ultimoMensajeEn: string;
  noLeidos: number;
  etiquetas: string[];
  creadoEn: string;
}

export interface MensajeWhatsapp {
  id: string;
  conversacionId: string;
  direccion: DireccionMensajeWhatsapp;
  texto: string;
  tipo: TipoMensajeWhatsapp;
  estado?: EstadoMensajeWhatsapp;
  whatsappMessageId?: string;
  enviadoPor?: string;
  // Motivo devuelto por la Graph API (o de red) cuando estado="fallido".
  error?: string;
  creadoEn: string;
}

// Contenido editable de las respuestas automáticas del bot de WhatsApp (ver
// @/lib/whatsapp/router y @/lib/whatsapp/contenido) — vive dentro de
// ConfigGlobal.textosBotWhatsapp, editable desde Web Settings → Menú Bot
// WhatsApp. A diferencia de PlantillaWhatsapp (catálogo abierto, sin
// conectar todavía), estos son campos fijos: cada uno está atado a una rama
// específica del router del bot. textoDescuentoInstrucciones acepta
// {{monto}}/{{dias}}; textoDescuentoConfirmacion acepta
// {{codigo}}/{{monto}}/{{fecha}} (ver aplicarVariables en
// @/lib/helpers/whatsapp). textoDescuentoPedirNombre/PedirPatente/PedirMail
// son los 3 pasos del flujo de registro de la Opción 5 (ver
// manejarPasoRegistroDescuento en @/lib/whatsapp/router);
// textoDescuentoPatenteInvalida/textoDescuentoMailInvalido se repiten como
// reintento si el dato no pasa la validación, sin avanzar de paso.
// textoPreciosIntro es solo el encabezado que
// antecede a la lista de precios/servicios: la lista en sí siempre se
// genera desde la tabla real, no es editable como texto libre.
// textoPreciosPedirTamano es el encabezado de la pregunta por el tamaño del
// vehículo que ahora antecede a esa lista (la Opción 1 pasó a ser un flujo
// de dos pasos, igual que DetailingTab en la web pide el tamaño antes de
// mostrar precios); las 4 opciones S/M/L/XL se generan desde
// TAMANOS_VEHICULO y tampoco son editables.
// textoPreciosTamanoInvalido se repite si la respuesta no calza con ningún
// tamaño, sin salir del flujo. Los campos
// patenteEstado* arman, línea por línea, el mensaje de consulta de
// patente (ver estadoPlanPorPatente en @/lib/whatsapp/router):
// patenteEstadoEncabezado acepta {{patente}}/{{nombre}}; patenteEstadoPlan
// acepta {{plan}} (que ya viene resuelto a patenteEstadoPlanVacio si el
// cliente no tiene plan); patenteEstadoLinea acepta {{estado}};
// patenteEstadoVencimiento acepta {{fecha}}; patenteEstadoAvisoPorVencer
// acepta {{dias}}. La etiqueta de estado en sí ("Vigente"/"Por
// vencer"/"Vencido"/"Sin plan") viene de planStatus() en
// @/lib/helpers/clientes y no es editable acá porque también se usa en
// insignias de estado del cliente fuera del bot. patenteEstadoCambioInvitacion
// es la línea que se agrega al final de una consulta de patente exitosa,
// invitando a escribir "cambio de patente" (ver iniciarCambioPatente en
// @/lib/whatsapp/router); los textoCambioPatente* son el flujo de un solo
// paso que sigue — mismo mecanismo diferido (patentePendiente) que
// solicitarCambioPatente en @/lib/serverActions/clientes, solo que iniciado por el
// propio cliente desde el bot. textoCambioPatenteConfirmacion acepta
// {{patente}}.
export interface TextosBotWhatsapp {
  menuPrincipal: string;
  textoPreciosIntro: string;
  textoPreciosPedirTamano: string;
  textoPreciosTamanoInvalido: string;
  textoContratarPlan: string;
  textoInfoPlan: string;
  textoQr: string;
  textoCambioAuto: string;
  horarioUbicacion: string;
  contactoHumano: string;
  patenteNoEncontrada: string;
  textoDescuentoInstrucciones: string;
  textoDescuentoPedirNombre: string;
  textoDescuentoPedirPatente: string;
  textoDescuentoPedirMail: string;
  textoDescuentoMailInvalido: string;
  textoDescuentoYaCliente: string;
  textoDescuentoPatenteInvalida: string;
  textoDescuentoConfirmacion: string;
  patenteEstadoEncabezado: string;
  patenteEstadoPlan: string;
  patenteEstadoPlanVacio: string;
  patenteEstadoLinea: string;
  patenteEstadoVencimiento: string;
  patenteEstadoAvisoPorVencer: string;
  patenteEstadoAvisoVencido: string;
  patenteEstadoCambioInvitacion: string;
  textoCambioPatenteSinCliente: string;
  textoCambioPatentePedirNueva: string;
  textoCambioPatenteInvalida: string;
  textoCambioPatenteEsLaMisma: string;
  textoCambioPatenteYaExiste: string;
  textoCambioPatenteConfirmacion: string;
  textoOpinionPedirNota: string;
  textoOpinionNotaInvalida: string;
  textoOpinionGracias: string;
  textoOpinionPedirComentario: string;
  textoOpinionGraciasReclamo: string;
}

// Plantilla de contenido (no una plantilla pre-aprobada de Meta, ver
// comentario en @/db/schema/whatsapp) para una situación del proceso de
// venta/suscripción o de ofertas y servicios — editable desde Web Settings →
// WhatsApp Plantillas, mismo patrón que PlantillaCorreo.
export interface PlantillaWhatsapp {
  id: string;
  nombre: string;
  categoria?: string;
  mensaje: string;
  activo: boolean;
  // Nombre/idioma del template ya aprobado en Meta Business Manager que
  // corresponde a esta situación (ver @/db/schema/whatsapp) — sin esto la
  // plantilla queda solo como borrador de contenido, no conectable a un envío
  // real vía enviarMensajePlantilla.
  metaNombre?: string;
  metaIdioma?: string;
  // Orden de variables que calza con los {{1}},{{2}}... posicionales del
  // template aprobado. Subconjunto de: nombre, patente, plan, monto,
  // fechaVencimiento, fechaVencimientoOferta, montoOferta, montoDescuento,
  // montoAPagar, diasValidez, patenteAnterior (patente y patenteAnterior solo
  // difieren en tipoEvento="cambio_patente", ver construirVariables en
  // @/lib/whatsapp/reglas). montoDescuento/montoAPagar solo se llenan si el
  // envío indica un precio base (ver enviarMensajesMasivosWhatsapp en
  // @/lib/whatsapp/masivo) — sin eso, montoOferta sigue siendo la única
  // variable disponible para mostrar el valor del cupón. fechaVencimiento es
  // el vencimiento del PLAN del cliente (vacío si no tiene uno, ej. clientes
  // sin plan) — fechaVencimientoOferta es hoy + diasValidez, la fecha límite
  // de la oferta del mensaje en sí, no depende de que el cliente tenga plan.
  metaVariables?: string[];
  // Marca manual de que metaNombre corresponde a un template realmente
  // aprobado en Meta (ver comentario en @/db/schema/whatsapp).
  metaAprobado: boolean;
}

export type TipoEventoReglaWhatsapp =
  | "venta_creada"
  | "plan_proximo_vencer"
  | "cobro_fallido"
  | "ingreso_plan_registrado"
  | "cambio_patente"
  | "primer_ingreso_mes"
  | "ticket_por_vencer"
  // Ingreso canjeando un ticket de pack (Promo 2/4 Lavados y sus upgrades).
  | "ingreso_ticket"
  // Ingreso que gasta el último ticket de un pack (de 2 o de 4 desde el
  // 27-oct-2026): ofrece la VIP. En esa pasada sale esta
  // en vez de "ingreso_ticket".
  | "ultimo_ticket_pack"
  // Cron diario: cliente sin plan vigente que lleva N días
  // (condicionDiasAntesVencimiento) sin pasar por el túnel.
  | "sin_visita"
  // Cron diario: cupón de "sin_visita" sin usar que vence en N días.
  | "cupon_por_vencer"
  // Cron diario: se le vencieron tickets de un pack sin usar y el mesón le
  // ofrece la recompra (ver procesarPacksVencidos).
  | "pack_vencido"
  // Cron diario: a los tickets de un pack que vencen hoy sin usar se les
  // alargan DIAS_PRORROGA_PACK días (una sola vez); el aviso sale la mañana
  // siguiente si siguen sin usarse (ver procesarPacksPorVencer).
  | "pack_extendido"
  // App nativa: el teléfono avisa que entró a la zona del local (geocerca,
  // ver /api/app/geocerca). Mismo filtro que "sin_visita": sin plan vigente y
  // N días (condicionDiasAntesVencimiento) o más sin venir.
  | "cerca_local"
  // Cron diario, promo del primer mes del Plan X3 (ver
  // procesarPromoPrimerMesX3): terminó su último pack y se cerró la ventana de
  // recompra sin comprar otro / viene seguido sin plan.
  | "fin_pack_x3"
  | "habitual_sin_plan"
  // Cron diario: el plan venció hace N días (condicionDiasAntesVencimiento) y
  // no volvió, sin cobro automático vivo (ver procesarPlanesVencidos).
  | "plan_vencido_dias"
  // Cron diario: el cobro automático lleva N días rechazado desde el primer
  // rechazo de la racha (ver procesarCobrosRechazados).
  | "cobro_rechazado_recordatorio"
  // Cron de cada 15 min: inscripción de tarjeta a medias hace N HORAS
  // (condicionDiasAntesVencimiento, ver procesarInscripcionesPendientes).
  | "inscripcion_pendiente";
// "cupon_regalo": código de referido abierto, para regalárselo a un amigo (ver
// rechazoCodigoReferido en @/lib/referidos); usa cuponValor/cuponValidezDias.
// Conserva el nombre de antes (oct-2026, "regalo del lavado") porque es el
// valor guardado en reglas_whatsapp.accion.
// "cupon_abierto": descuento abierto para la próxima visita, de cualquier
// patente y sin premio de referido; usa cuponValor/cuponValidezDias.
export type AccionReglaWhatsapp = "cupon_descuento" | "cupon_regalo" | "cupon_abierto" | "mensaje_simple";
// Ver `canal` en @/db/schema/whatsapp.
// "push": notificación de la app nativa (ver @/lib/push/fcm); sin respaldo
// por otro canal.
export type CanalReglaWhatsapp = "whatsapp" | "sms" | "correo" | "push";

// Regla de negocio ("cuándo mandar qué") — ver plan de "motor de reglas
// WhatsApp" y comentario en @/db/schema/whatsapp. Editable desde Web
// Settings → Reglas WhatsApp.
export interface ReglaWhatsapp {
  id: string;
  nombre: string;
  activa: boolean;
  tipoEvento: TipoEventoReglaWhatsapp;
  condicionTipoVenta?: string;
  condicionPlanes?: string[];
  // Solo aplica a tipoEvento="venta_creada" — ver comentario en
  // @/db/schema/whatsapp.
  condicionExcluirConCupon?: boolean;
  // Solo manda el mensaje si la venta de origen todavía da derecho al upgrade
  // del lavado único — ver comentario en @/db/schema/whatsapp.
  condicionSoloSiUpgradeDisponible?: boolean;
  condicionDiasAntesVencimiento?: number;
  condicionPasadasMin?: number;
  condicionPasadasMax?: number;
  delayDias: number;
  delayMinutos?: number;
  accion: AccionReglaWhatsapp;
  cuponEsPorcentaje?: boolean;
  cuponValor?: number;
  cuponValidezDias?: number;
  plantillaWhatsappId: string;
  canal: CanalReglaWhatsapp;
  creadoEn: string;
  creadoPor?: string;
}

// "prorroga": aviso de "pack_extendido", programado para la mañana siguiente.
export type OrigenTipoDisparoReglaWhatsapp = "venta" | "cliente" | "cobro" | "ingreso" | "cupon" | "prorroga";
// "procesando": el cron lo tomó (evita que dos crons lo manden dos veces).
// "omitido": llegó la hora pero ya no correspondía (ej. el regalo del
// lavado a quien compró tickets en esa hora).
export type EstadoDisparoReglaWhatsapp = "programado" | "procesando" | "enviado" | "error" | "omitido";

// Auditoría + idempotencia de cada disparo de una ReglaWhatsapp — ver
// comentario en @/db/schema/whatsapp.
export interface DisparoReglaWhatsapp {
  id: string;
  reglaId: string;
  origenTipo: OrigenTipoDisparoReglaWhatsapp;
  origenId: string;
  clienteId?: string;
  patente?: string;
  cuponId?: string;
  mensajeWhatsappId?: string;
  estado: EstadoDisparoReglaWhatsapp;
  enviarEn: string;
  creadoEn: string;
}

// Fila enriquecida para el historial de envíos (Web Settings → Historial
// WhatsApp) — join de disparosReglaWhatsapp con reglasWhatsapp, clientes y
// mensajesWhatsapp, de solo lectura (no tiene su propio dataAccess de
// escritura). `mensajeTexto` trae "[Plantilla: nombre]" tal cual lo guarda
// enviarMensajePlantilla en @/lib/whatsapp/enviar.
export interface HistorialReglaWhatsapp {
  id: string;
  creadoEn: string;
  reglaNombre: string;
  origenTipo: OrigenTipoDisparoReglaWhatsapp;
  patente?: string;
  clienteNombre?: string;
  estado: EstadoDisparoReglaWhatsapp;
  mensajeTexto?: string;
  mensajeEstado?: EstadoMensajeWhatsapp;
  mensajeError?: string;
}

// Resultado de un envío masivo manual (Web Settings → Mensajes Únicos, ver
// @/lib/whatsapp/masivo) — a diferencia de ReglaWhatsapp/DisparoReglaWhatsapp
// (motor de eventos, con su propia tabla de auditoría) este es un envío
// puntual disparado a mano por un admin a un grupo de clientes filtrado en el
// momento, así que no queda fila de "campaña" propia: el resultado se
// muestra una sola vez en la UI justo después de enviar, y cada mensaje
// individual sigue quedando igual en mensajes_whatsapp (visible en la
// conversación del cliente respectivo).
export interface ResultadoEnvioMasivoWhatsapp {
  total: number;
  enviados: number;
  fallidos: number;
  sinTelefono: number;
  // true si accion="cupon_descuento" y el lote de cupones no se pudo guardar
  // (ver enviarMensajesMasivosWhatsapp en @/lib/whatsapp/masivo) — en ese caso
  // no se envió ningún mensaje del lote, a diferencia de `fallidos` normal
  // (que sí intentó el envío contra la Graph API).
  cuponError?: boolean;
}

// Mismo resultado para el envío masivo por SMS (ver enviarMensajesMasivosSms
// en @/lib/sms/masivo), más los que se saltan sin intentar: `omitidos` son
// clientes con sinComunicacionAuto (pidieron no recibir) y `repetidos` los que
// ya tienen un SMS de la misma campaña.
export interface ResultadoEnvioMasivoSms extends ResultadoEnvioMasivoWhatsapp {
  omitidos: number;
  repetidos: number;
  // Segmentos efectivamente enviados (lo que cobra el proveedor).
  segmentos: number;
  // Primer error devuelto por el proveedor, para mostrarlo en pantalla (ej.
  // sin saldo o credenciales mal cargadas) sin tener que ir a los logs.
  primerError?: string;
}

export type EstadoMensajeSms = "pendiente" | "enviado" | "fallido";

// Web Settings → Mensajes de texto (ver resumenSmsPorCampana en
// @/lib/dataAccess/sms). `regla` solo viene en los SMS de reglas automáticas.
export interface ResumenSmsCampana {
  campana: string;
  regla?: string;
  enviados: number;
  segmentos: number;
  fallidos: number;
}

export interface SmsEnviado {
  id: string;
  telefono: string;
  campana: string;
  texto: string;
  segmentos: number;
  estado: EstadoMensajeSms;
  error?: string;
  creadoEn: string;
}

// Saldo de la cuenta LabsMobile (ver saldoLabsMobile en @/lib/sms/enviar).
export type SaldoSms = { creditos: number; creditosPorSms: number } | { error: string };
