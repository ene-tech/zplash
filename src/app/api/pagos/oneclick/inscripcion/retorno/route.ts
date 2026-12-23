import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, cobrosOneclick, comprasOneclick, suscripcionesOneclick, ventas } from "@/db/schema";
import {
  conservaTarjetaAlReinscribir,
  diasVencido,
  esInscripcionSoloTarjeta,
  esMarcaInscripcionFallida,
  INSCRIPCION_FALLIDA,
  MARCA_SOLO_TARJETA,
  PLAN_X3,
  planDeSuscripcion,
  planStatus,
  promoPrimerCobroOneclick,
} from "@/lib/helpers";
import { enlazarAtribucionOneclick, enlazarAtribucionOneclickReciente } from "@/lib/atribucion/guardar";
import { buscarClientePorPatente, registrarAceptacionPoliticas } from "@/lib/dataAccess/clientes";
import { calcularOfertasPlanDeCliente } from "@/lib/dataAccess/ofertasPlan";
import {
  cobrarCompraOneclick,
  cobrarOfertaOneclick,
  cobrarSuscripcion,
  ErrorCompraOneclick,
  esConceptoCompraOneclick,
  migrarDeWooCommerceLegacy,
  MSG_LAVADO_SIN_CONFIRMAR,
  otorgarTicketReactivacion,
} from "@/lib/pagos";
import { oneclickInscription } from "@/lib/transbank";

export const runtime = "nodejs";

function redirectResultado(origin: string, estado: string, buyOrder?: string): NextResponse {
  const url = new URL("/pagar/resultado", origin);
  url.searchParams.set("estado", estado);
  // Con el buyOrder la página de resultado manda la compra al pixel de Meta.
  if (buyOrder) url.searchParams.set("buyOrder", buyOrder);
  return NextResponse.redirect(url, { status: 303 });
}

// Igual que Webpay Plus, el retorno de la inscripción llega con TBK_TOKEN
// por GET en API 1.1+ (POST en versiones anteriores) — se aceptan ambos.
async function procesarRetorno(origin: string, tbkToken: string | null): Promise<NextResponse> {
  // La marca de una inscripción fallida vive en la misma columna que el token:
  // mandada a mano en la URL calzaría con filas ajenas.
  if (!tbkToken || esMarcaInscripcionFallida(tbkToken)) {
    return redirectResultado(origin, "error");
  }

  const db = getDb();
  // Dos formas del mismo token: la re-inscripción de una tarjeta que ya cobra
  // lo guarda con MARCA_SOLO_TARJETA pegada cuando viene de "Mis tarjetas"
  // (ver /api/pagos/oneclick/inscribir); Transbank siempre devuelve el pelado.
  const [suscripcion] = await db
    .select()
    .from(suscripcionesOneclick)
    .where(inArray(suscripcionesOneclick.tokenInscripcion, [tbkToken, tbkToken + MARCA_SOLO_TARJETA]))
    .limit(1);
  if (!suscripcion) {
    console.error("Suscripción Oneclick no encontrada para token", tbkToken);
    return redirectResultado(origin, "error");
  }

  // "pendiente_solo_tarjeta" = inscripción disparada desde "Mis tarjetas" en
  // Mi Cuenta (ver /api/pagos/oneclick/inscribir): a diferencia del flujo de
  // /pagar, acá el cliente solo quiere guardar la tarjeta, no pagar un ciclo
  // ahora — más abajo no se llama a cobrarSuscripcion() para ese caso.
  const esSoloTarjeta = esInscripcionSoloTarjeta(suscripcion.estado, suscripcion.tokenInscripcion);
  // Re-inscripción sobre una tarjeta que ya cobra: la fila sigue "activa" (o
  // suspendida/pausada) a propósito, así que el estado no sirve para saber si
  // hay algo en vuelo — el token con el que la encontramos ya lo dice.
  const conservaTarjeta = conservaTarjetaAlReinscribir(suscripcion);
  // Compra de tickets en /pagar con "guardar mi tarjeta" (ver /inscribir): la
  // tarjeta queda solo para compras y se cobra esa compra al volver. /inscribir
  // no la deja pasar sobre una tarjeta viva, así que acá nunca conserva una.
  const compra =
    esSoloTarjeta && !conservaTarjeta && esConceptoCompraOneclick(suscripcion.compraPendiente) ? suscripcion.compraPendiente : null;
  if (suscripcion.estado !== "pendiente" && !esSoloTarjeta && !conservaTarjeta) {
    // Ya procesado (doble callback): no repetir el cobro inmediato. Si el
    // primero alcanzó a cobrar pero no a unir la campaña, se reintenta: solo
    // mira el cobro de los últimos 10 minutos, no una renovación del cron.
    if (suscripcion.estado === "activa") await enlazarAtribucionOneclickReciente(suscripcion.id);
    return redirectResultado(origin, suscripcion.estado === "activa" ? "ok" : "anulado");
  }

  // La inscripción falló o el cliente la abandonó. Si la fila ya tenía una
  // tarjeta que cobra, queda como estaba y solo cambia el token: el par
  // (username, tbkUser) viejo sigue vivo en Transbank —empezar una inscripción
  // no da de baja nada— y cancelarla acá era apagarle la renovación automática
  // al cliente por intentar cambiar de tarjeta.
  async function inscripcionFallida() {
    await db
      .update(suscripcionesOneclick)
      .set({
        estado: conservaTarjeta ? suscripcion.estado : "cancelada",
        // Para el aviso del mesón: si lo que falló era el plan o solo guardar
        // la tarjeta. Una activa o pausada no lleva marca: esa sigue cobrando.
        tokenInscripcion:
          conservaTarjeta && suscripcion.estado !== "suspendida"
            ? null
            : esSoloTarjeta
              ? INSCRIPCION_FALLIDA.soloTarjeta
              : INSCRIPCION_FALLIDA.plan,
        compraPendiente: null,
        // Una de solo compras no cobra plan: el que escribió /inscribir para
        // este intento no queda (lo pudo pedir cualquiera con la patente).
        ...(suscripcion.soloCompras ? { plan: null } : {}),
        actualizadoEn: new Date().toISOString(),
      })
      // Solo si la inscripción sigue en vuelo: si Transbank avisa dos veces a
      // la vez, el otro aviso ya pudo activarla y cobrarla (deja el token en
      // null), y este la dejaba "cancelada" recién pagada.
      .where(and(eq(suscripcionesOneclick.id, suscripcion.id), eq(suscripcionesOneclick.tokenInscripcion, suscripcion.tokenInscripcion!)));
  }

  // "Mis tarjetas" habla de guardar una tarjeta; la compra de tickets, de un pago.
  const mensajesDeTarjeta = esSoloTarjeta && !compra;
  let resultado: { response_code: number; tbk_user?: string; authorization_code?: string; card_type?: string; card_number?: string };
  try {
    resultado = await oneclickInscription().finish(tbkToken);
  } catch (error) {
    console.error("Error confirmando inscripción Oneclick", error);
    await inscripcionFallida();
    return redirectResultado(origin, mensajesDeTarjeta ? "tarjeta_error" : "error");
  }

  if (resultado.response_code !== 0 || !resultado.tbk_user) {
    await inscripcionFallida();
    return redirectResultado(origin, mensajesDeTarjeta ? "tarjeta_anulada" : "anulado");
  }

  if (compra) {
    // Ni aceptación del X5, ni políticas de plan, ni migración de Woo, ni fecha
    // de cobro: esta tarjeta no renueva nada (ver soloCompras). Solo queda lista
    // para comprar de un toque, empezando por esta compra.
    const activadas = await db
      .update(suscripcionesOneclick)
      .set({
        username: suscripcion.patente,
        tbkUser: resultado.tbk_user,
        cardTipo: resultado.card_type || null,
        cardUltimosDigitos: resultado.card_number || null,
        estado: "activa",
        proximoCobro: null,
        soloCompras: true,
        compraPendiente: null,
        tokenInscripcion: null,
        actualizadoEn: new Date().toISOString(),
      })
      .where(and(eq(suscripcionesOneclick.id, suscripcion.id), eq(suscripcionesOneclick.tokenInscripcion, suscripcion.tokenInscripcion!)))
      .returning({ id: suscripcionesOneclick.id });
    if (!activadas.length) return redirectResultado(origin, "compra_error");
    try {
      const { estado, buyOrder } = await cobrarCompraOneclick({ patente: suscripcion.patente, concepto: compra, trasInscribir: true });
      if (estado !== "aprobada" || !buyOrder) return redirectResultado(origin, "compra_rechazada");
      // Como el primer cobro de un plan: la venta queda con el operador del QR
      // y la campaña de la que vino (guardarAtribucionPendiente en /inscribir).
      try {
        const [hecha] = await db
          .select({ ventaId: comprasOneclick.ventaId })
          .from(comprasOneclick)
          .where(eq(comprasOneclick.id, buyOrder))
          .limit(1);
        if (hecha?.ventaId) {
          if (suscripcion.operadorQr) await db.update(ventas).set({ operadorQr: suscripcion.operadorQr }).where(eq(ventas.id, hecha.ventaId));
          await enlazarAtribucionOneclick(suscripcion.id, { buyOrder, ventaId: hecha.ventaId });
        }
      } catch (error) {
        console.error("No se pudo atribuir la compra con tarjeta guardada", suscripcion.patente, buyOrder, error);
      }
      return redirectResultado(origin, "ok", buyOrder);
    } catch (error) {
      console.error("Error en la compra tras inscribir la tarjeta", suscripcion.patente, compra, error);
      // Un rechazo de negocio (el descuento cubre el total, el pack se apagó)
      // no cobró nada: no se le dice "si se cobró, lo revisamos".
      const sinCobro = error instanceof ErrorCompraOneclick && error.message !== MSG_LAVADO_SIN_CONFIRMAR;
      return redirectResultado(origin, sinCobro ? "compra_no_cobrada" : "compra_error");
    }
  }

  // Consentimiento del cliente del ilimitado viejo: la pantalla le mostró el
  // aviso (AvisoPasaAX5) y el botón que apretó decía "Contratar Plan X5", no
  // "renovar tu plan". Sin esta marca, cobrarSuscripcion no le cobra ni el
  // primer cargo de la inscripción (ver requiereValidacionX5), así que se graba
  // antes de leer la ficha y de cobrar, acá y no en /inscribir: ese endpoint es
  // público y con la patente sola cualquiera daba el sí en nombre del cliente.
  // Llegar a este punto, en cambio, exige una inscripción que Transbank ya
  // confirmó. `isNull` no pisa una aceptación anterior: la fecha del primer sí
  // es la que sirve de prueba.
  //
  // "Solo tarjeta" queda fuera: ese flujo es "Mis tarjetas", guardar un medio
  // de pago sin contratar nada. Ahí el cliente nunca vio el aviso ni apretó un
  // botón que dijera Plan X5, así que no aceptó nada.
  if (!esSoloTarjeta) {
    await db
      .update(clientes)
      .set({ aceptoX5En: new Date().toISOString() })
      .where(and(eq(clientes.patente, suscripcion.patente), isNull(clientes.aceptoX5En)));
    // Mismo motivo: /pagar no deja inscribir sin marcar la casilla de
    // políticas, y acá se registra recién con la tarjeta ya confirmada.
    if (suscripcion.email) await registrarAceptacionPoliticas(suscripcion.email);
  }

  // Ficha completa (no un subset de columnas): más abajo se le calcula la
  // promoción de reactivación, que necesita plan/fechaContratacion/heredado.
  const cliente = await buscarClientePorPatente(suscripcion.patente);

  if (esSoloTarjeta) {
    // Sin cobro inmediato: si la patente tiene un plan vigente, el próximo
    // cobro automático queda agendado justo para su vencimiento real (nunca
    // antes, para no duplicar lo que el cliente ya pagó por otro medio). Si
    // no tiene plan vigente, la tarjeta queda guardada pero sin fecha de
    // cobro — el cron (que solo mira proximoCobro <= ahora) la deja en paz
    // hasta que el cliente contrate/renueve y quede con un vencimiento real.
    const vencimientoFuturo = cliente?.vencimiento && new Date(cliente.vencimiento) > new Date() ? cliente.vencimiento : null;
    // Cambiar de tarjeta no reagenda el ciclo: la fila que ya venía cobrando se
    // queda con SU proximoCobro (puede estar atrasado a propósito, con el cron
    // reintentando; pisarlo con null era otra forma de apagarle la renovación
    // automática al cliente). Solo se completa si no tenía fecha.
    //
    // Y tampoco la despierta: la que estaba "suspendida" (baja hecha por el
    // admin) o pausada por el candado del X5 conserva su estado. Promoverla a
    // "activa" con esa fecha atrasada le cobraba un ciclo entero al día
    // siguiente, en la pantalla que promete "No se hace ningún cobro ahora".
    const proximoCobro = conservaTarjeta ? suscripcion.proximoCobro || vencimientoFuturo : vencimientoFuturo;

    await db
      .update(suscripcionesOneclick)
      .set({
        // username junto con tbkUser: start() se llamó con la patente, y si
        // esta fila venía compartiendo la tarjeta de otro auto (ver
        // compartir-tarjeta) el par tiene que quedar consistente — authorize()
        // exige el mismo username con el que se inscribió ese tbkUser.
        username: suscripcion.patente,
        tbkUser: resultado.tbk_user,
        cardTipo: resultado.card_type || null,
        cardUltimosDigitos: resultado.card_number || null,
        estado: conservaTarjeta ? suscripcion.estado : "activa",
        proximoCobro,
        // Una tarjeta nueva desde "Mis tarjetas" es para la renovación
        // automática; cambiar la tarjeta de una que ya existía conserva su
        // papel (la de solo compras sigue siendo solo para compras).
        soloCompras: conservaTarjeta ? suscripcion.soloCompras : false,
        compraPendiente: null,
        tokenInscripcion: null,
        actualizadoEn: new Date().toISOString(),
      })
      .where(eq(suscripcionesOneclick.id, suscripcion.id));

    migrarDeWooCommerceLegacy(cliente, suscripcion.patente);
    return redirectResultado(origin, "tarjeta_guardada");
  }

  const activada = {
    ...suscripcion,
    // Ver el comentario del username en la rama de arriba: el cobro que sigue
    // usa este objeto, así que el par (username, tbkUser) tiene que ir junto.
    username: suscripcion.patente,
    tbkUser: resultado.tbk_user,
    estado: "activa" as const,
    proximoCobro: new Date().toISOString(),
  };
  await db
    .update(suscripcionesOneclick)
    .set({
      username: suscripcion.patente,
      tbkUser: resultado.tbk_user,
      cardTipo: resultado.card_type || null,
      cardUltimosDigitos: resultado.card_number || null,
      estado: "activa",
      proximoCobro: activada.proximoCobro,
      // Contrató un plan con esta tarjeta: desde ahora sí renueva.
      soloCompras: false,
      compraPendiente: null,
      tokenInscripcion: null,
      actualizadoEn: new Date().toISOString(),
    })
    .where(eq(suscripcionesOneclick.id, suscripcion.id));

  migrarDeWooCommerceLegacy(cliente, suscripcion.patente);

  // ¿El plan venía vencido? Se mira ANTES de cobrar, porque el cobro de acá
  // abajo es justamente lo que lo reactiva (ver aplicarPagoAprobado).
  const veniaVencido = !!cliente && diasVencido(cliente) !== null;
  // Promoción que le calza a esta patente (ver promoPrimerCobroOneclick): el
  // cliente que llega sin plan vigente e inscribe su tarjeta entra pagando ese
  // precio y no el de lista de la renovación automática — es la misma oferta
  // que Mi Cuenta cobra vía cobrarOfertaOneclick y la que /pagar le anunció
  // antes de mandarlo a Transbank (ver /api/pagos/estado). Se recalcula acá con
  // datos frescos, nunca se confía en lo que el cliente vio en pantalla. Es
  // solo por este primer cobro: los meses siguientes los cobra el cron al
  // precio normal de la renovación automática.
  //
  // Solo para el X5: las promociones de reactivación son del X5 y
  // cobrarOfertaOneclick deja al cliente en ese plan. El que eligió el Plan X3
  // paga su precio de lista desde el primer mes (ver cobrarSuscripcion).
  const promo =
    cliente && planStatus(cliente).cls === "bad" && planDeSuscripcion(suscripcion.plan) !== PLAN_X3
      ? promoPrimerCobroOneclick(await calcularOfertasPlanDeCliente(cliente))
      : undefined;

  // Tarjeta inscrita: cobra ya mismo en vez de esperar al cron del día
  // siguiente, para que el plan quede activo de inmediato.
  try {
    const { estado } = promo
      ? await cobrarOfertaOneclick(suscripcion.patente, promo.tipo, promo.monto)
      : // Suspendida = el cobro automático se dio de baja (ver
        // cobrarSuscripcion, opción reiniciarCiclo): la recontratación parte
        // hoy, no en el aniversario del plan que se suspendió.
        await cobrarSuscripcion(activada, { reiniciarCiclo: suscripcion.estado === "suspendida" });
    // El cobro que acaba de quedar aprobado: su id (buyOrder) va a la página de
    // resultado para el pixel de Meta, y su venta se le anota al operador del
    // QR para el ranking de ventas. Aparte y sin frenar nada, igual que el
    // ticket de abajo: el cargo ya está hecho.
    let buyOrderCobro: string | undefined;
    if (estado === "aprobada") {
      try {
        const [cobro] = await db
          .select({
            id: cobrosOneclick.id,
            ventaId: cobrosOneclick.ventaId,
            // El cobro recién hecho, no uno viejo de la misma suscripción (si
            // esta vuelta aprobó sin dejar fila nueva, a Meta no va nada).
            recien: sql<boolean>`${cobrosOneclick.creadoEn} > now() - interval '10 minutes'`,
          })
          .from(cobrosOneclick)
          .where(and(eq(cobrosOneclick.suscripcionId, suscripcion.id), eq(cobrosOneclick.estado, "aprobada")))
          .orderBy(desc(cobrosOneclick.creadoEn))
          .limit(1);
        if (cobro?.recien) buyOrderCobro = cobro.id;
        if (suscripcion.operadorQr && cobro?.ventaId) {
          await db.update(ventas).set({ operadorQr: suscripcion.operadorQr }).where(eq(ventas.id, cobro.ventaId));
        }
        if (cobro?.recien && cobro.ventaId) {
          await enlazarAtribucionOneclick(suscripcion.id, { buyOrder: cobro.id, ventaId: cobro.ventaId });
        }
      } catch (error) {
        console.error("No se pudo atribuir la venta al operador del QR", suscripcion.patente, error);
      }
    }
    if (estado === "aprobada" && veniaVencido) {
      // Promo: registrar tarjeta de pago automático teniendo el plan vencido
      // deja 1 ticket de lavado full túnel gratis, para cualquier vehículo,
      // vigente DIAS_TICKET_REACTIVACION días, y un correo con el código —una sola vez por
      // cliente, ver otorgarTicketReactivacion, que devuelve null si ya la
      // usó. Fuera de la transacción del cobro (cobrarSuscripcion abre la
      // suya): el cargo ya está hecho, y no emitir el ticket nunca puede
      // costarle el plan al cliente, por eso se registra el error y se sigue.
      try {
        await otorgarTicketReactivacion({
          patente: suscripcion.patente,
          email: suscripcion.email,
          creadoPor: "Promo reactivación (Oneclick)",
        });
      } catch (error) {
        console.error("No se pudo emitir el ticket de la promo de reactivación", suscripcion.patente, error);
      }
    }
    return redirectResultado(origin, estado === "aprobada" ? "ok" : "error", buyOrderCobro);
  } catch (error) {
    console.error("Error en el primer cobro tras inscripción Oneclick", error);
    return redirectResultado(origin, "error");
  }
}

export async function GET(request: NextRequest) {
  return procesarRetorno(request.nextUrl.origin, request.nextUrl.searchParams.get("TBK_TOKEN"));
}

export async function POST(request: NextRequest) {
  const origin = request.nextUrl.origin;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return redirectResultado(origin, "error");
  }
  const tbkToken = form.get("TBK_TOKEN");
  return procesarRetorno(origin, typeof tbkToken === "string" ? tbkToken : null);
}
