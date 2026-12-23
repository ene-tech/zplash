import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, notLike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, cupones, ingresos, mensajesWhatsapp, plantillasWhatsapp, precios as tablaPrecios, suscripcionesOneclick } from "@/db/schema";
import { getConfig } from "@/lib/dataAccess/config";
import { clienteFromRow } from "@/lib/dataAccess/clientes";
import { cuponFromRow, descuentosDePatenteWhere } from "@/lib/dataAccess/cupones";
import { derivacionPendiente } from "@/lib/dataAccess/whatsapp/derivaciones";
import {
  KEYS_PROMOS_LAVADOS,
  PLANES,
  PLAN_X3,
  cuponDescuentoDePatente,
  cuponDescuentoDePlan,
  cuponValeEnSoloTunel,
  descuentoNoUsableHoy,
  diaCaja,
  esCuponSoloX3,
  esFinDeSemanaOFestivo,
  fmtCaducidad,
  fmtCLP,
  fmtVencimiento,
  isValidPatente,
  normPlate,
  pasesIncluidos,
  periodoPlan,
  planStatus,
  planVigente,
  precioConCupon,
  precioLavadoUnico,
  precioSoloTunel,
  sumarDias,
} from "@/lib/helpers";
import { cotizarPlanWeb } from "@/lib/pagos";
import { POLITICAS } from "@/lib/politicas";
import { haceCuanto } from "@/lib/whatsapp/derivaciones";
import { invitarDescuentoPrimeraVez } from "@/lib/whatsapp/router";
// Sin la caché de Next (getPreciosPublicos): el agente también corre en el
// script de prueba, fuera de Next, y 4 consultas no pesan al lado de Claude.
import { leerPreciosPublicos } from "@/lib/preciosPublicos";
import { textoCatalogoVehiculos } from "@/lib/vehiculos";
import type { Cliente, ConversacionWhatsapp, Cupon, Precios } from "@/types";

// Agente conversacional con Claude para el WhatsApp del negocio (sep-2026).
// Reemplaza al menú por palabras clave (@/lib/whatsapp/router) en las
// conversaciones que le asigna el webhook (@/app/api/whatsapp/route.ts). El
// embudo medido antes de construirlo: de 113 conversaciones con intención de
// compra, 3 recibían el link de pago — el menú no entendía la pregunta.
//
// Foco (desde 26-oct-2026): traer gente nueva con el descuento de primera vez
// e informar a los clientes. Ya no empuja el Plan X5: da el link solo si lo
// piden. Qué puede y qué no: informa, cotiza y entrega el link de pago; lo
// único que escribe es el estado del flujo del descuento de primera vez (ver
// invitarDescuentoPrimeraVez), que después sigue el bot de siempre. No crea
// otros cupones ni cambia patentes; lo que necesita una persona lo deriva (y
// el webhook avisa a Gerencia por push).
// Los datos de un cliente salen únicamente de herramientas que filtran por el
// teléfono que escribe — la misma regla que estadoPlanPorPatente
// (@/lib/whatsapp/patente) — así la privacidad no depende del modelo.

// Cada modelo acepta parámetros distintos: Haiku 4.5 no tiene `effort` ni
// thinking adaptativo, y los `fallbacks` de servidor son para Opus 5.5 (si
// Claude rechaza un mensaje, lo reintenta otro modelo en la misma llamada).
const PARAMETROS_MODELO = {
  "claude-opus-5-5": {
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
  },
  "claude-sonnet-5": { thinking: { type: "adaptive" }, output_config: { effort: "high" } },
  "claude-haiku-4-5": { thinking: { type: "enabled", budget_tokens: 2048 } },
} satisfies Record<string, Partial<Anthropic.Beta.MessageCreateParamsNonStreaming>>;
export type ModeloAgente = keyof typeof PARAMETROS_MODELO;
// US$ por millón de tokens (lista de Anthropic): entrada, caché leída, caché
// escrita, salida. Si cambian los precios, cambiar acá: de esto sale el
// contador de gasto del agente (Historial WhatsApp).
const PRECIOS: Record<ModeloAgente, RespuestaAgente["uso"]> = {
  "claude-opus-5-5": { entrada: 4, cacheLeida: 0.2, cacheEscrita: 5, salida: 20 },
  "claude-sonnet-5": { entrada: 2, cacheLeida: 0.2, cacheEscrita: 2.5, salida: 10 },
  "claude-haiku-4-5": { entrada: 1, cacheLeida: 0.1, cacheEscrita: 1.25, salida: 5 },
};
export function costoUsd(uso: RespuestaAgente["uso"], modelo: ModeloAgente = MODELO): number {
  const p = PRECIOS[modelo];
  return (uso.entrada * p.entrada + uso.cacheLeida * p.cacheLeida + uso.cacheEscrita * p.cacheEscrita + uso.salida * p.salida) / 1e6;
}
// AGENTE_WHATSAPP_MODELO elige cuál (ver scripts/probar-agente-whatsapp.mts
// para compararlos); cualquier otro valor cae en Opus 5.5.
export const MODELO: ModeloAgente =
  (process.env.AGENTE_WHATSAPP_MODELO as ModeloAgente) in PARAMETROS_MODELO ? (process.env.AGENTE_WHATSAPP_MODELO as ModeloAgente) : "claude-opus-5-5";
const MAX_VUELTAS = 6;
// Lo que se le muestra de historial: las campañas se contestan hasta días
// después, y sin el mensaje que les llegó el agente no sabe de qué oferta
// le hablan.
const HORAS_HISTORIAL = 72;
const MAX_MENSAJES_HISTORIAL = 40;

export type RespuestaAgente = {
  texto: string;
  // Motivo, cuando el agente decidió que esto lo tiene que ver una persona.
  derivar?: string;
  // Para el script de prueba y los logs: qué herramientas usó y cuánto costó.
  herramientas: string[];
  uso: { entrada: number; cacheLeida: number; cacheEscrita: number; salida: number };
};

// La clave se pega a mano en Vercel: se aceptan la línea entera del .env
// ("ANTHROPIC_API_KEY=sk-ant-..."), comillas y espacios, que antes daban un
// 401 silencioso con el menú respondiendo en su lugar.
export function claveAnthropic(): string {
  return (process.env.ANTHROPIC_API_KEY || "").replace(/^\s*ANTHROPIC_API_KEY\s*=/, "").replace(/["'`\s]/g, "");
}

let cliente: Anthropic | undefined;
function anthropic() {
  // 40s por llamada, sin reintento: el webhook tiene maxDuration 120 y el
  // ciclo entero corta a los PLAZO_MS (ver responderConAgente), dejando margen
  // para que el catch de route.ts alcance a mandar el menú.
  cliente ??= new Anthropic({ apiKey: claveAnthropic(), timeout: 40_000, maxRetries: 0 });
  return cliente;
}

const HERRAMIENTAS: Anthropic.Beta.BetaTool[] = [
  {
    name: "consultar_vehiculos",
    description:
      "Devuelve los vehículos registrados con el teléfono de esta conversación: plan, estado, vencimiento, lavados usados en el mes, " +
      "cobro automático, descuento vigente (para qué sirve y en cuánto queda el lavado), precio exacto que verá al pagar y su link de pago. " +
      "Si el cliente menciona una patente, pásala en `patente`: si no está registrada o es de otro teléfono, devuelve solo el precio " +
      "general y el link, sin datos de nadie. Úsala antes de hablar de precios, planes, vencimientos o cupones de un cliente.",
    input_schema: {
      type: "object",
      properties: { patente: { type: "string", description: "Patente mencionada por el cliente, si la hay (ej. ABCD12)." } },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: "ofrecer_descuento_primera_vez",
    description:
      "Le envía a una persona que nunca ha venido a ZPlash la invitación al descuento de primera vez: el monto, cómo quedan los precios " +
      "con el descuento y la pregunta por su nombre para generar su código (después se le piden patente y correo automáticamente). " +
      "Úsala solo si consultar_vehiculos dijo que no hay vehículos registrados con este teléfono.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "derivar_a_persona",
    description:
      "Avisa al equipo de ZPlash para que una persona continúe la conversación por este mismo WhatsApp. " +
      "Úsala cuando el cliente lo pida, ante reclamos, daños, cobros que no reconoce, reembolsos, cambio de patente o de auto, " +
      "el plan ilimitado antiguo, o cualquier cosa que requiera hacer algo que tú no puedes.",
    input_schema: {
      type: "object",
      properties: { motivo: { type: "string", description: "Resumen de una línea para el equipo: qué necesita el cliente." } },
      required: ["motivo"],
      additionalProperties: false,
    },
  },
];

function linkPago(patente: string) {
  return `https://zplash.cl/pagar?item=plan&patente=${encodeURIComponent(patente)}`;
}

/**
 * Dónde sirve hoy el descuento atado a esta patente y en cuánto queda, con el
 * mismo criterio que lo cobra el mesón (cuponDescuentoDePatente). Antes la
 * ficha solo miraba el plan online y el agente le decía al cliente de una
 * campaña que su descuento no servía para un lavado, cuando es justo para eso
 * (dic-2026). Es UN cupón de un solo uso: los usos son alternativas.
 */
export function descuentoVigente(lista: Cupon[], patente: string, precios: Precios, planCotizado: string, ahora: Date = new Date()) {
  const vigencia = (c: Cupon) => `código ${c.codigo}, válido hasta el ${fmtCaducidad(c.fechaCaducidad)} (incluido)`;
  const monto = (c: Cupon) => (c.esPorcentaje ? `${c.valor}%` : fmtCLP(c.valor));
  const local = cuponDescuentoDePatente(lista, patente, "local", ahora);
  // El del plan: sin los que son solo para el lavado (ver esCuponSoloLavado).
  const web = cuponDescuentoDePlan(lista, patente, ahora);
  const planX3 = cuponDescuentoDePlan(lista, patente, ahora, true);
  const noHoy = descuentoNoUsableHoy(lista, patente, ahora);
  const precio = precioLavadoUnico(precios);
  const exterior = precioSoloTunel(precios);

  const usos: string[] = [];
  if (local) {
    usos.push(
      `En el local, para el Lavado Full Túnel: queda en ${fmtCLP(precioConCupon(precio, local))} (normal ${fmtCLP(precio)}). En caja se aplica con solo decir la patente, con cualquier medio de pago. Descuento de ${monto(local)}, ${vigencia(local)}.`
    );
    if (exterior > 0 && cuponValeEnSoloTunel(local))
      usos.push(`También en el local, para el lavado exterior sin aspirado autoservicio: queda en ${fmtCLP(precioConCupon(exterior, local))} (normal ${fmtCLP(exterior)}).`);
  }
  if (web)
    usos.push(
      `En el primer cobro del ${planCotizado} pagado por el link: ya está restado en pagandoConTarjetaAutomatico${web.codigo === local?.codigo ? "" : `. Descuento de ${monto(web)}, ${vigencia(web)}`}.`
    );
  if (planX3 && esCuponSoloX3(planX3)) usos.push(`Solo para el primer mes del Plan X3 contratado en la web: descuento de ${monto(planX3)}, ${vigencia(planX3)}.`);
  if (noHoy && noHoy.cupon.codigo !== local?.codigo) usos.push(`Hoy no se puede usar: ${noHoy.motivo}. Descuento de ${monto(noHoy.cupon)}, ${vigencia(noHoy.cupon)}.`);
  return usos.length ? usos : "ninguno";
}

async function fichaVehiculo(c: Cliente) {
  const db = getDb();
  const estado = planStatus(c);
  const plan = c.plan ? planVigente(c) : null;
  const [cotizacion, [suscripcion], tickets, filasDescuentos, filasPrecios] = await Promise.all([
    cotizarPlanWeb(c, db),
    db
      .select({ estado: suscripcionesOneclick.estado, soloCompras: suscripcionesOneclick.soloCompras })
      .from(suscripcionesOneclick)
      // Por patente, como el resto de la app: cliente_id nunca se llena.
      .where(eq(suscripcionesOneclick.patente, c.patente))
      .orderBy(desc(suscripcionesOneclick.creadoEn))
      .limit(1),
    // Tickets de lavado gratis de esta patente: los asignados (ej. Promo
    // Reactivación) y los de la Promo 2 Lavados, mismo criterio que Mi Cuenta.
    // Sin esto el agente decía "no tiene código" a quien sí tenía uno.
    db
      .select({ codigo: cupones.codigo, fechaCaducidad: cupones.fechaCaducidad })
      .from(cupones)
      .where(
        and(
          eq(cupones.tipo, "vale"),
          eq(cupones.usado, false),
          gt(cupones.fechaCaducidad, new Date().toISOString()),
          or(
            eq(cupones.patenteAsignada, c.patente),
            and(inArray(cupones.nombreLote, KEYS_PROMOS_LAVADOS), sql`${cupones.patentesAutorizadas} ? ${c.patente}`)
          )
        )
      ),
    db
      .select()
      .from(cupones)
      .where(descuentosDePatenteWhere(c.patente)),
    db.select().from(tablaPrecios),
  ]);
  const precios = Object.fromEntries(filasPrecios.map((p) => [p.plan, { normal: p.normal, promo: p.promo }]));

  const cupon = cotizacion.cupon;
  let lavadosDelMes: string | undefined;
  if (estado.cls !== "bad" && c.vencimiento) {
    const { inicio, fin } = periodoPlan(c);
    const usados = (
      await db
        .select({ id: ingresos.id })
        .from(ingresos)
        .where(and(eq(ingresos.clienteId, c.id), gte(ingresos.fecha, inicio.toISOString()), lt(ingresos.fecha, fin.toISOString())))
    ).length;
    const incluidos = pasesIncluidos(plan);
    lavadosDelMes = incluidos ? `${usados} de ${incluidos}` : `${usados} (plan sin tope)`;
  }

  const primerCobro = cotizacion.primerCobroAuto > 0 ? cotizacion.primerCobroAuto : cotizacion.precioAutoMensual;
  return {
    patente: c.patente,
    nombre: c.nombre || undefined,
    plan: plan ?? "Sin plan",
    estado: estado.label,
    vencimiento: c.vencimiento ? `válido hasta el ${fmtVencimiento(c.vencimiento)} (incluido)` : undefined,
    lavadosDelMes,
    // El automático viejo (WooCommerce) no pasa por suscripcionesOneclick: sin
    // esto, al cliente que sí lo tiene se le decía que no.
    cobroAutomatico:
      suscripcion?.estado === "activa" && !suscripcion.soloCompras
        ? "activo (tarjeta inscrita)"
        : c.renovacionAutoWooDesde && !c.suscripcionCanceladaEn
          ? "activo en el sistema antiguo (WooCommerce)"
          : suscripcion?.estado === "activa"
            ? "no tiene renovación automática (tiene una tarjeta guardada solo para comprar tickets de un toque)"
            : (suscripcion?.estado ?? "no inscrito"),
    descuentoVigente: descuentoVigente(filasDescuentos.map(cuponFromRow), c.patente, precios, c.plan === PLAN_X3 ? PLAN_X3 : PLANES[0]),
    ticketsLavadoGratis: tickets.length
      ? tickets.map((t) => `código ${t.codigo}, válido hasta el ${fmtCaducidad(t.fechaCaducidad)} (incluido)`)
      : "ninguno",
    pagandoConTarjetaAutomatico: `${fmtCLP(primerCobro)} el primer mes, después ${fmtCLP(cotizacion.precioAutoMensual)} al mes automático`,
    motivoDelPrecio:
      cotizacion.promoAuto?.tipo === "reactivacion"
        ? "Promoción de reactivación por tener el plan vencido."
        : cupon
          ? "Precio mensual con el cupón restado."
          : "Precio mensual normal.",
    renovarUnMesSinAutomatico: fmtCLP(cotizacion.precioFinal),
    linkDePago: linkPago(c.patente),
  };
}

async function consultarVehiculos(telefono: string, patenteCruda?: string): Promise<string> {
  const db = getDb();
  // Solo fichas con auto: un comprador de la tienda sin patente no es un vehículo.
  const propios = (await db.select().from(clientes).where(eq(clientes.telefono, telefono))).map(clienteFromRow).filter((c) => c.patente);
  const patente = patenteCruda ? normPlate(patenteCruda) : undefined;

  if (patente && !propios.some((c) => c.patente === patente)) {
    if (!isValidPatente(patente)) return JSON.stringify({ error: `"${patenteCruda}" no parece una patente chilena válida.` });
    const precios = await leerPreciosPublicos();
    const [existe] = await db.select({ id: clientes.id }).from(clientes).where(eq(clientes.patente, patente)).limit(1);
    return JSON.stringify({
      patente,
      nota: existe
        ? "Esta patente está registrada con OTRO teléfono: no reveles ningún dato de ella. Solo puedes dar el precio general y el link; al abrirlo verá su precio exacto."
        : "Patente nueva, sin historial en ZPlash.",
      precioPlanPrimeraContratacion: fmtCLP(precios.planPrimera.precio),
      linkDePago: linkPago(patente),
    });
  }

  const elegidos = patente ? propios.filter((c) => c.patente === patente) : propios;
  if (!elegidos.length) {
    return JSON.stringify({
      nota: "No hay vehículos registrados con este teléfono: probablemente nunca ha venido. Ofrécele el descuento de primera vez (ofrecer_descuento_primera_vez).",
    });
  }
  return JSON.stringify(await Promise.all(elegidos.map(fichaVehiculo)));
}

// Donde el cliente reserva solo su hora para el lavado de chasis.
const LINK_AGENDA_CHASIS = "https://zplash.cl/servicios/chasis-grafitado";

// Instrucciones fijas + datos del negocio. Va primero y sin nada que cambie
// por mensaje (fecha, teléfono) para que el prompt caching lo reutilice entre
// conversaciones; lo variable va al final, en un mensaje de sistema.
async function instrucciones(): Promise<string> {
  const [{ textosBotWhatsapp }, precios] = await Promise.all([getConfig(), leerPreciosPublicos()]);
  const politicas = POLITICAS.map((s) => `${s.titulo}\n${s.puntos.map((p) => `- ${p}`).join("\n")}`).join("\n\n");
  return `Eres el asistente de WhatsApp de ZPlash CarWash, un túnel de lavado en Temuco, Chile. Atiendes a clientes y posibles clientes como lo haría una persona amable y resolutiva del equipo.

# Tu objetivo
Resolver lo que pregunta quien escribe. Usa consultar_vehiculos para saber quién es, y según eso:
- *Persona que nunca ha venido* (consultar_vehiculos dice que no hay vehículos registrados con este teléfono): queremos que venga a conocernos. Llama ofrecer_descuento_primera_vez y después responde en pocas líneas lo que preguntó. No le preguntes antes si le interesa el descuento ni lo anuncies ("le genero su código", "le envío la invitación"): la herramienta ya le manda el monto, los precios con descuento y le pide su nombre, así que no repitas nada de eso. Como la invitación va justo después de tu texto y termina pidiendo el nombre, tu texto no puede terminar en una pregunta ni en dos puntos. Por iniciativa propia ofrécelo una sola vez por conversación, y si no le interesa no insistas; si después lo pide (o quiere retomar el código), vuelve a usarla.
- *Cliente con plan vigente*: tu trabajo es informarle (lavados usados del mes, vencimiento, cobro automático, tickets o códigos que tenga, horario, qué incluye el lavado). No le ofrezcas comprar nada ni le recuerdes lavados sin usar.
- *Cliente sin plan o con el plan vencido*: responde lo que pregunte, incluidos los tickets o códigos que tenga. No le ofrezcas el plan por iniciativa propia.
- A cualquiera que pregunte cómo contratar o renovar el Plan X5, cotízalo con consultar_vehiculos y entrégale su link de pago con la patente ya puesta (si no sabes la patente, pídela).

# Cómo se contrata el plan (solo si preguntan)
- Online: el link de pago (zplash.cl/pagar con su patente). Se paga con tarjeta y queda con cobro automático mensual; se da de baja cuando quiera desde Mi Cuenta.
- En el local: en caja le muestran un código QR que abre ese mismo link; lo paga con su tarjeta desde su celular ahí mismo.
- El Plan Ilimitado antiguo ya no se vende. Si el cliente lo tenía y está vencido, explícale su situación y ofrécele el Plan X5 con su link. Deriva solo si tiene dudas de un cobro o de su suscripción antigua.
- Los descuentos de las campañas están cargados a la patente: descuentoVigente en consultar_vehiculos dice para qué sirve el del cliente, en cuánto queda y hasta cuándo. Lo normal es usarlo en el Lavado Full Túnel en el local: basta con decir la patente en caja (no hace falta mostrar el código) y se puede pagar con cualquier medio de pago. Es de un solo uso: si sirve para el lavado o para el plan, es uno o el otro. Nómbralo siempre como descuento para el Lavado Full Túnel, con su "válido hasta el … (incluido)". El link de pago de un lavado suelto (zplash.cl/pagar) no lo rebaja: para el lavado, se usa en el local.
- Los tickets de lavado gratis (ticketsLavadoGratis en consultar_vehiculos) se canjean dando el código en caja, para un lavado de esa patente. Si el cliente pide su código, dáselo tal cual: la herramienta solo muestra los de patentes registradas con su teléfono.
- El precio exacto de cada cliente (con promociones y cupón) sale de consultar_vehiculos. Nunca calcules ni inventes un precio distinto.
- Sin una patente cotizada, el Plan X5 se informa "desde" el precio de planPrimera (el que muestra la web) y se pide la patente para el precio exacto. El precio de lista (plan.precio) es pagar un mes en el local sin cobro automático: menciónalo solo si preguntan por esa forma de pago.
- Nunca sugieras cancelar, dar de baja ni detener un cobro automático. Si el cliente lo pide, explica que se hace desde Mi Cuenta o deriva.

# Qué incluye cada cosa
- El Lavado Full Túnel (único o del plan): lavamos toda la parte exterior del vehículo con hidrolavadora y túnel en menos de 5 minutos. Después el cliente puede usar gratis, sin límite de tiempo, nuestras 15 estaciones de aspirado en formato autoservicio para limpiar el interior: cada una tiene aspiradora 360, pistola de aire comprimido para sopletear el interior y máquina para limpiar los pisos de goma. Cuando pregunten qué incluye o cuánto vale el lavado, cuéntalo así, partiendo por el precio (ej. "Vale $9.990. Lavamos toda la parte exterior…").
- La "Zona Aspirado Autoservicio" con precio propio es solo para quien quiere aspirar sin lavar.
- El Lavado de Chasis con Ducha Química (para retirar barro y óxido): levantamos el auto en elevador, hacemos un aseo superficial con hidrolavadora y aplicamos un producto alcalino que retira el barro, la grasa y el aceite. Luego una segunda ducha química ácida retira el contaminante ferroso (óxido, etc.) y se enjuaga. Su precio va por tamaño en dos tramos: S y M pagan lo mismo, y L y XL pagan lo mismo. S/M son los city car, hatchback, sedanes, SUV chicos (ej. Groove, Creta, Kicks, Jimny) y furgones chicos (ej. Kangoo, Partner, Berlingo); L/XL son los SUV medianos y grandes (ej. RAV4, Tucson), las camionetas pick-up, las vans y los furgones grandes. Si te dicen el modelo, búscalo en Tamaño por modelo y da solo el precio de su tramo; si el modelo no está ahí y no es claro de qué tramo es, o no sabes qué auto es, da los dos tramos así ("S/M $X, L/XL $Y"), nunca uno solo para XL. Después del lavado de chasis se pueden agregar, cada uno con su precio (en Precios vigentes): la Ducha Grafitada (ducha transparente que lo deja protegido contra la corrosión por 6 meses, y se lubrican los bujes de goma y los soportes bajo el motor y el chasis); el Pintado de Chasis Triple Acción Antióxido, para autos con principios de óxido; y la Antigravilla y Protector de Bajos. El lavado de chasis toma alrededor de 2 horas, con la Ducha Grafitada alrededor de 2 horas y media en total, y con el Pintado de Chasis alrededor de 4 horas en total (con los dos, 5 horas). Se agenda en ${LINK_AGENDA_CHASIS}: ahí el cliente elige su auto, puede agregar la Ducha Grafitada, el Pintado de Chasis Triple Acción Antióxido o los dos (son los únicos adicionales que se suman en el link), ve los días y horas disponibles y reserva sin pagar (se paga en el local). Cuando pregunten en qué consiste, cuéntalo así. Si preguntan cuándo se puede hacer, cómo agendar o si quieren hacerlo, entrega ese link, escrito tal cual; no digas qué días u horas hay disponibles, porque eso se ve en el link. Si preguntan si pueden llegar sin hora, recomienda agendar para asegurar su cupo. La Antigravilla no se agrega en el link: si quieren sumarla a su hora, deriva. No cierres preguntando si quieren reservar: basta con el link.
- Si el precio de un cliente tiene un motivo (motivoDelPrecio en consultar_vehiculos), explícalo con ese motivo y no con otro.

# Reglas
- Responde primero lo que el cliente preguntó con los datos que tienes, aunque después derives: nunca contestes solo "ya avisé al equipo".
- No escribas nada antes de usar una herramienta: lo que escribas antes no le llega al cliente. Primero usa las herramientas y después responde completo, en un solo mensaje.
- No ofrezcas lo que no puedes hacer tú: recordatorios, reservas, agendar horas o llamar. La hora para el chasis la reserva el propio cliente en el link de agenda: nunca digas que se la agendaste o se la vas a agendar.
- ZPlash ya no ofrece Detailing ni servicios adicionales (tapiz, alfombra, techo, motor), salvo el Lavado de Chasis con Ducha Química y sus adicionales (Ducha Grafitada, Pintado de Chasis Triple Acción Antióxido, Antigravilla y Protector de Bajos; precios en Precios vigentes). Si preguntan por los otros, dilo con amabilidad y ofrece el lavado en túnel o el Lavado de Chasis con Ducha Química. El chasis se agenda en ${LINK_AGENDA_CHASIS}. Si ya tenían un servicio agendado y quieren cambiarlo, anularlo o tienen dudas de esa hora, deriva.
- Usa solo la información de este mensaje y de tus herramientas: no supongas, no inventes ni agregues explicaciones propias. Si no sabes algo, no lo rellenes: deriva (derivar_a_persona) y deja que el equipo responda.
- Fuera del descuento de primera vez (ofrecer_descuento_primera_vez), no puedes dar descuentos, crear cupones, cambiar patentes, cobrar, reembolsar ni cancelar nada: para eso deriva.
- Nunca reveles datos de una patente que no esté registrada con el teléfono de esta conversación.
- Al derivar, dile que ya le avisaste al equipo y que le responderán por este mismo chat. No prometas plazos.
- El equipo se entera solo si llamas derivar_a_persona en esta misma respuesta. Nunca digas que le avisaste, le pasaste el caso o le volviste a avisar al equipo sin haberla llamado ahora, aunque en el historial ya se lo hayas dicho antes.
- Si el contexto dice que el chat ya fue derivado y nadie ha contestado, no digas que el equipo lo está revisando ni que ya lo vio: no lo sabes. Si el cliente insiste, pregunta qué pasó o agrega datos, llama derivar_a_persona otra vez (en el motivo pon que insiste y qué agregó) y dile que le volviste a avisar al equipo. Si pregunta otra cosa, respóndela sin volver a derivar.
- Ante un reclamo (cobros, reembolsos, cómo se contrató algo, atención, daños), no le des la razón ni se la quites: no digas "tiene razón", no opines sobre si ZPlash hizo algo mal, si se le informó bien o qué "debe" hacer la empresa, y no repitas sus acusaciones como hechos. Tampoco prometas reembolsos, reversos ni que se resolverá a su favor. Deriva con derivar_a_persona y responde solo: "Entiendo su molestia. Ya le pasé su caso al equipo para que lo revise y le responda por este mismo chat." No agregues nada más: ni qué va a revisar el equipo, ni detalles de su caso, ni explicaciones; el resto lo resuelve el equipo.
- Si el mensaje no es para ZPlash (respuestas automáticas de otras empresas, spam), responde solo con: NO_RESPONDER
- Si el cliente solo agradece o se despide y no hay nada más que decir, responde con una despedida muy corta.
- En Chile "ya no más", "ya po", "ya, nada más" o "eso no más" al cierre significan "está bien / eso es todo": trátalo como despedida, no como que pide dejar de recibir mensajes. Solo es una baja si lo dice claro (ej. "no me manden más mensajes", "sáquenme de la lista").

# Estilo
- Español de Chile, formal y cordial: siempre de usted (nunca tutees ni uses voseo), aunque el cliente tutee. Mensajes cortos: 1 a 4 líneas salvo que pidan una lista de precios.
- Para nombrar al cliente usa "Don" o "Señora" con su primer nombre (ej. "Don Juan", "Señora María"), como máximo una vez: en tu primer saludo de la conversación. En el resto de los mensajes no lo repitas (sonaría poco natural): basta con hablarle de usted. Úsalo únicamente si el nombre deja claro cuál corresponde; si es ambiguo, un apodo, una empresa o no lo sabes, no adivines: trátelo de usted sin título ni nombre.
- Formato de WhatsApp: *negrita* con un asterisco, sin títulos ni markdown de links; escribe los links tal cual. Emojis con moderación.
- Una sola pregunta por mensaje.

# Ubicación y horario
${textosBotWhatsapp.horarioUbicacion}
Qué horario corre hoy y cuáles son los próximos feriados viene al final, junto con la fecha. El 1 de enero, el 1 de mayo, el 18 y 19 de septiembre y el 25 de diciembre son feriados irrenunciables: si el texto de arriba no dice expresamente si ese día se abre, no confirmes que está abierto ni cerrado; deriva para que el equipo lo confirme.

# Precios vigentes (CLP)
${JSON.stringify(precios)}

# Tamaño por modelo (para el precio del lavado de chasis)
${textoCatalogoVehiculos()}

# Políticas del servicio (las que acepta el cliente)
${politicas}`;
}

// Historial de la conversación como turnos para Claude. Las plantillas se
// guardan como "[Plantilla: nombre]" (ver registrarSalida en ./enviar): se
// reemplazan por su texto para que el agente sepa qué oferta le llegó.
async function historial(conversacionId: string, hastaISO?: string): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const db = getDb();
  const hasta = hastaISO ?? new Date().toISOString();
  const desde = new Date(new Date(hasta).getTime() - HORAS_HISTORIAL * 3600_000).toISOString();
  const filas = (
    await db
      .select({ direccion: mensajesWhatsapp.direccion, texto: mensajesWhatsapp.texto, tipo: mensajesWhatsapp.tipo })
      .from(mensajesWhatsapp)
      .where(and(eq(mensajesWhatsapp.conversacionId, conversacionId), gte(mensajesWhatsapp.creadoEn, desde), lte(mensajesWhatsapp.creadoEn, hasta)))
      .orderBy(desc(mensajesWhatsapp.creadoEn))
      .limit(MAX_MENSAJES_HISTORIAL)
  ).reverse();

  const plantillas = new Map(
    (await db.select({ meta: plantillasWhatsapp.metaNombre, mensaje: plantillasWhatsapp.mensaje }).from(plantillasWhatsapp).orderBy(asc(plantillasWhatsapp.creadoEn))).map(
      (p) => [p.meta, p.mensaje]
    )
  );

  const turnos: Anthropic.Beta.BetaMessageParam[] = filas.map((f) => {
    if (f.direccion === "entrante") return { role: "user", content: f.texto };
    const nombre = f.tipo === "plantilla" ? /^\[Plantilla: (.+)\]$/.exec(f.texto)?.[1] : undefined;
    const texto = nombre ? `[Mensaje automático que le envió ZPlash]\n${plantillas.get(nombre) ?? nombre}` : f.texto;
    return { role: "assistant", content: texto };
  });
  // La API exige que empiece el usuario: si la conversación la abrió una
  // campaña, se antepone una marca (turnos seguidos del mismo rol se unen).
  if (turnos[0]?.role === "assistant") turnos.unshift({ role: "user", content: "[Inicio del chat]" });
  return turnos;
}

/** Qué horario corre hoy y qué feriados vienen: sin esto el agente daba el
 * horario de lunes a viernes un feriado (8-dic-2026). `festivos` es la lista
 * de Administrador de Ingresos → Config, la misma del horario del mesón. */
export function contextoHorario(hoy: string, festivos: string[]): string {
  const dia = (ymd: string) =>
    new Date(`${ymd}T12:00:00`).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
  const limite = sumarDias(hoy, 21);
  const proximos = festivos.filter((f) => f > hoy && f <= limite).sort();
  const esFestivo = festivos.includes(hoy);
  return [
    `Hoy ${esFestivo ? "es feriado: " : ""}corre el horario de ${esFinDeSemanaOFestivo(new Date(`${hoy}T12:00:00`), festivos) ? "sábado, domingo y festivos" : "lunes a viernes"}.`,
    proximos.length ? `Próximos feriados (corre el horario de sábado, domingo y festivos): ${proximos.map(dia).join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** ¿El texto le dice al cliente que el equipo quedó avisado o le va a
 * responder? Si el agente lo escribe sin llamar derivar_a_persona, nadie se
 * entera (pasó el 17 y 18-dic-2026): el código deriva igual. */
export function prometeAviso(texto: string): boolean {
  return (
    /\b((avis|inform|notifi|deriv|traspas)\p{L}*|(pas|envi)(o|é|aré|amos|aremos))(?!\p{L})[^.!?\n]{0,40}\b(equipo|gerencia)\b/iu.test(texto) ||
    /\bequipo\b[^.!?\n]{0,40}\b(avisado|informado|al tanto|tiene su caso|tiene el caso|revis\p{L}*|respond\p{L}*|contest\p{L}*|contact\p{L}*|confirm\p{L}*|escrib\p{L}*)/iu.test(texto)
  );
}

async function ultimoEntrante(conversacionId: string): Promise<string | undefined> {
  const [fila] = await getDb()
    .select({ id: mensajesWhatsapp.id })
    .from(mensajesWhatsapp)
    .where(
      and(
        eq(mensajesWhatsapp.conversacionId, conversacionId),
        eq(mensajesWhatsapp.direccion, "entrante"),
        // Reacciones, stickers, fotos sin texto ("[reaction]"...): no las
        // contesta nadie, así que no dejan vieja la respuesta en curso.
        notLike(mensajesWhatsapp.texto, "[%")
      )
    )
    .orderBy(desc(mensajesWhatsapp.creadoEn))
    .limit(1);
  return fila?.id;
}

// Tope del ciclo completo (varias llamadas a Claude + herramientas), bajo el
// maxDuration 120 del webhook: si se pasa, lanza y el menú alcanza a salir.
const PLAZO_MS = 80_000;

/**
 * Respuesta del agente al último mensaje del cliente. `texto` vacío = no hay
 * nada que enviar (el mensaje no era para ZPlash, o el cliente escribió de
 * nuevo y contesta la llamada siguiente), pero `derivar` se respeta igual.
 * Lanza si la API falla, se pasa del plazo o Claude se niega a responder: el
 * webhook cae al bot de siempre. `hastaISO` solo lo usa el script de prueba,
 * para responder como si fuera ese momento de una conversación pasada.
 */
export async function responderConAgente(
  conversacion: ConversacionWhatsapp,
  telefono: string,
  hastaISO?: string
): Promise<RespuestaAgente> {
  const inicio = Date.now();
  const resultado: RespuestaAgente = { texto: "", herramientas: [], uso: { entrada: 0, cacheLeida: 0, cacheEscrita: 0, salida: 0 } };
  const entranteInicial = await ultimoEntrante(conversacion.id);
  const mensajes = await historial(conversacion.id, hastaISO);
  if (mensajes.at(-1)?.role !== "user") return resultado;

  const momento = new Date(hastaISO ?? Date.now());
  const ahora = momento.toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "full", timeStyle: "short" });
  const [{ festivos }, pendiente] = await Promise.all([
    getConfig(),
    // Sin la tabla (SQL sin pegar) contesta igual, sin este dato.
    derivacionPendiente(conversacion.id, momento.toISOString()).catch((e) => {
      console.error("Agente WhatsApp: no se pudo leer si el chat está derivado", e);
      return undefined;
    }),
  ]);
  const contexto = [
    `Ahora es ${ahora} en Chile. ${contextoHorario(diaCaja(momento.toISOString()), festivos)}`,
    `Nombre del contacto en WhatsApp: ${conversacion.nombreContacto || "desconocido"}.`,
    pendiente ? `Este chat ya fue derivado al equipo hace ${haceCuanto(pendiente.desde, momento)} y nadie ha contestado todavía. Motivo: ${pendiente.motivo}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  // Lo que cambia en cada llamada va en un bloque DESPUÉS del punto de caché:
  // las instrucciones (y las herramientas, que van antes) se reutilizan
  // entre conversaciones.
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: await instrucciones(), cache_control: { type: "ephemeral" } },
    { type: "text", text: contexto },
  ];
  // Solo lo que escribe en la última vuelta: Opus 5.5 entrega lo que escribe
  // antes de usar una herramienta como razonamiento oculto, no como texto, así
  // que las herramientas le piden escribir la respuesta completa al final. Si
  // aun así cierra sin decir nada, sale lo último que alcanzó a escribir.
  let texto = "";
  // Texto fijo del descuento de primera vez: lo agrega el código al final, no
  // el modelo, para que el monto, los precios y la pregunta por el nombre
  // salgan siempre iguales a lo que espera el flujo.
  // undefined = todavía no se consultó; null = ya es cliente, no aplica.
  let invitacion: string | null | undefined;

  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    if (Date.now() - inicio > PLAZO_MS) throw new Error(`Agente WhatsApp: se pasó de ${PLAZO_MS / 1000}s`);
    const respuesta = await anthropic().beta.messages.create({
      model: MODELO,
      max_tokens: 16000,
      ...PARAMETROS_MODELO[MODELO],
      system,
      tools: HERRAMIENTAS,
      messages: mensajes,
    });
    resultado.uso.entrada += respuesta.usage.input_tokens;
    resultado.uso.cacheLeida += respuesta.usage.cache_read_input_tokens ?? 0;
    resultado.uso.cacheEscrita += respuesta.usage.cache_creation_input_tokens ?? 0;
    resultado.uso.salida += respuesta.usage.output_tokens;

    // Ni el modelo de respaldo quiso responder: que conteste el menú.
    if (respuesta.stop_reason === "refusal") throw new Error("Agente WhatsApp: Claude se negó a responder");

    const escrito = respuesta.content
      .flatMap((b) => (b.type === "text" && b.text.trim() && b.text.trim() !== "FIN" ? [b.text.trim()] : []))
      .join("\n\n");
    if (escrito) texto = escrito;
    const usos = respuesta.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (respuesta.stop_reason !== "tool_use" || !usos.length) {
      resultado.texto = texto.includes("NO_RESPONDER") ? "" : texto;
      // El cliente escribió de nuevo mientras el agente pensaba ("hola",
      // "cuántos lavados", "?"): esta respuesta queda vieja y la del último
      // mensaje, que ya ve todo, es la que sale. Si decidió derivar, eso sí
      // se mantiene: la llamada siguiente no ve esta herramienta en el historial.
      if (!hastaISO && (await ultimoEntrante(conversacion.id)) !== entranteInicial) resultado.texto = "";
      if (!resultado.derivar && prometeAviso(resultado.texto)) {
        const ultimo = mensajes.findLast((m) => m.role === "user" && typeof m.content === "string")?.content as string | undefined;
        resultado.derivar = `Le dijo al cliente que el equipo le respondería. Último mensaje: "${(ultimo ?? "").slice(0, 120)}"`;
      }
      // La invitación sale igual: el flujo ya quedó esperando el nombre, y
      // sin la pregunta su próximo mensaje se tomaría como nombre.
      if (invitacion) resultado.texto = [resultado.texto, invitacion].filter(Boolean).join("\n\n");
      return resultado;
    }

    mensajes.push({ role: "assistant", content: respuesta.content });
    const resultados: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const uso of usos) {
      resultado.herramientas.push(uso.name);
      const entrada = uso.input as { patente?: string; motivo?: string };
      let contenido: string;
      try {
        if (uso.name === "consultar_vehiculos") contenido = await consultarVehiculos(telefono, entrada.patente);
        else if (uso.name === "ofrecer_descuento_primera_vez") {
          if (invitacion === undefined) invitacion = await invitarDescuentoPrimeraVez(conversacion, telefono, !!hastaISO);
          contenido = invitacion
            ? "Listo: después de tu mensaje se le envía la invitación con el monto, los precios con descuento y la pregunta por su nombre. Escribe ahora solo la respuesta a lo que preguntó, sin repetir nada de eso; si no preguntó nada más, responde solo: FIN"
            : "Este teléfono ya es cliente del lavado: el descuento de primera vez no aplica. No se lo ofrezcas.";
        } else if (uso.name === "derivar_a_persona") {
          resultado.derivar = entrada.motivo || "El cliente necesita a una persona";
          contenido = "Listo, el equipo fue avisado. Escribe ahora el mensaje completo para el cliente: lo que preguntó y puedas responder, y que el equipo le contestará por este mismo chat.";
        } else contenido = `Herramienta desconocida: ${uso.name}`;
      } catch (error) {
        console.error(`Agente WhatsApp: error en ${uso.name}`, error);
        resultados.push({ type: "tool_result", tool_use_id: uso.id, content: "Error consultando los datos, intenta de nuevo o deriva.", is_error: true });
        continue;
      }
      resultados.push({ type: "tool_result", tool_use_id: uso.id, content: contenido });
    }
    mensajes.push({ role: "user", content: resultados });
  }
  throw new Error(`Agente WhatsApp: sin respuesta final tras ${MAX_VUELTAS} vueltas`);
}
