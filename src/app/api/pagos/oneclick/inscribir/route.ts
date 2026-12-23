import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { perfiles, precios, suscripcionesOneclick } from "@/db/schema";
import { buscarClientePorPatente } from "@/lib/dataAccess/clientes";
import {
  conservaTarjetaAlReinscribir,
  isValidEmail,
  isValidPatente,
  MARCA_SOLO_TARJETA,
  MENSAJE_PAGO_NON_GRATO,
  normPlate,
  PLAN_X3,
  PLANES_ONECLICK,
  planDeSuscripcion,
  precioLavadoUnicoWeb,
  precioPromoLavados,
  uid,
} from "@/lib/helpers";
import { esConceptoCompraOneclick, type ConceptoCompraOneclick } from "@/lib/pagos/cobrarLavadoOneclick";
import { guardarAtribucionPendiente } from "@/lib/atribucion/guardar";
import { telefonoDeCompra } from "@/lib/pagos/telefonoCompra";
import type { Precios } from "@/types";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { oneclickInscription } from "@/lib/transbank";

export const runtime = "nodejs";

const LIMITE_REQUESTS = 10;
const VENTANA_MS = 5 * 60 * 1000;

// Inicia la inscripción de tarjeta para renovación automática mensual.
// username exigido por Transbank = patente normalizada (única por diseño de
// la tabla clientes, y no cambia si el cliente ya existe o es nuevo).
export async function POST(request: NextRequest) {
  try {
    if (await rateLimited(`oneclick-inscribir:${clienteIp(request)}`, LIMITE_REQUESTS, VENTANA_MS)) {
      return NextResponse.json({ error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
    }

    let body: { patente?: string; email?: string; telefono?: string; soloGuardar?: boolean; operador?: string; plan?: string; compra?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
    }

    const patente = normPlate(body.patente);
    if (!isValidPatente(patente)) {
      return NextResponse.json({ error: "Patente inválida" }, { status: 400 });
    }
    const email = (body.email || "").trim().toLowerCase();
    if (!isValidEmail(email)) {
      return NextResponse.json({ error: "Email inválido" }, { status: 400 });
    }
    const { telefono, error: errorTelefono } = await telefonoDeCompra(body.telefono, patente);
    if (errorTelefono) {
      return NextResponse.json({ error: errorTelefono }, { status: 400 });
    }
    // "pendiente_solo_tarjeta" viaja hasta /inscripcion/retorno (vía la misma
    // fila) para que ese callback sepa que esto vino de "Mis tarjetas" y no
    // debe cobrar de inmediato como sí hace el flujo normal de /pagar — ver
    // el comentario en /inscripcion/retorno/route.ts.
    //
    // `compra` = comprar tickets en /pagar con la casilla "guardar mi tarjeta":
    // la inscripción no contrata plan; el retorno guarda la tarjeta como solo
    // para compras (soloCompras) y cobra esa compra de un toque. Viaja igual
    // que "solo guardar" (no cobra un plan al volver) más compraPendiente.
    if (body.compra !== undefined && !esConceptoCompraOneclick(body.compra)) {
      return NextResponse.json({ error: "Producto inválido" }, { status: 400 });
    }
    const compra = body.compra as ConceptoCompraOneclick | undefined;
    if (compra && (body.soloGuardar || body.plan !== undefined)) {
      return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
    }
    const estadoPendiente = body.soloGuardar || compra ? "pendiente_solo_tarjeta" : "pendiente";
    // Plan que va a cobrar la tarjeta (X5 o X3). Sin plan = X5, que es lo que
    // mandan Mi Cuenta y cualquier cliente viejo de /pagar.
    if (body.plan !== undefined && !(PLANES_ONECLICK as readonly string[]).includes(body.plan)) {
      return NextResponse.json({ error: "Plan inválido" }, { status: 400 });
    }
    const planElegido = planDeSuscripcion(body.plan);

    // Cliente non grato (ver nonGrato en @/db/schema/clientes): no inscribe
    // tarjeta, que sería la puerta a un cobro.
    if ((await buscarClientePorPatente(patente))?.nonGrato) {
      return NextResponse.json({ error: MENSAJE_PAGO_NON_GRATO }, { status: 403 });
    }

    const db = getDb();

    // Operador del QR del mesón (?op= en /pagar): viene del cliente, así que
    // solo cuenta si es el id de un perfil que existe, y se guarda su nombre.
    // Se escribe siempre (null si no vino) para que una inscripción posterior
    // desde otra puerta no herede la atribución de la anterior.
    const [perfilQr] =
      typeof body.operador === "string" && body.operador
        ? await db.select({ nombre: perfiles.nombre }).from(perfiles).where(eq(perfiles.id, body.operador)).limit(1)
        : [];
    const operadorQr = perfilQr?.nombre ?? null;

    // La aceptación del paso al X5 (clientes.aceptoX5En) se graba al VOLVER de
    // Transbank, no acá: este endpoint es público —solo pide una patente, que
    // va pintada en el auto— y esa marca es justamente la que levanta el
    // candado de cobrarSuscripcion. Grabándola acá, un POST con la patente de
    // un cliente del ilimitado viejo le daba el sí en su nombre y el cron le
    // cobraba la migración al X5 con su propia tarjeta. Ver
    // /inscripcion/retorno, que la graba con la inscripción ya confirmada por
    // Transbank y antes del primer cobro.

    // Una compra con "guardar tarjeta" solo sirve si la patente no tiene ya una
    // tarjeta viva: este endpoint es público (pide solo la patente) y no puede
    // reemplazarle la tarjeta a otro, ni convertir en "solo compras" una que ya
    // renueva un plan. Con tarjeta viva, /pagar paga ese ticket por Webpay
    // (`usarWebpay`) y el dueño la usa de un toque desde Mi Cuenta.
    const [filaPrevia] = await db.select().from(suscripcionesOneclick).where(eq(suscripcionesOneclick.patente, patente)).limit(1);
    if (compra) {
      if (conservaTarjetaAlReinscribir(filaPrevia)) {
        return NextResponse.json({ error: "Esta patente ya tiene una tarjeta guardada", usarWebpay: true }, { status: 409 });
      }
      // Un pack apagado ($0) no se ofrece: mejor saberlo antes de mandar a
      // Transbank que guardar la tarjeta y no poder cobrar.
      const filasPrecios = await db.select().from(precios);
      const preciosMap: Precios = Object.fromEntries(filasPrecios.map((f) => [f.plan, { normal: f.normal, promo: f.promo }]));
      const precio = compra === "lavado_unico" ? precioLavadoUnicoWeb(preciosMap) : precioPromoLavados(preciosMap, compra);
      if (precio <= 0) {
        return NextResponse.json({ error: "Este producto no está disponible por ahora" }, { status: 400 });
      }
    }

    const returnUrl = new URL("/api/pagos/oneclick/inscripcion/retorno", request.nextUrl.origin).toString();
    const respuesta = await oneclickInscription().start(patente, email, returnUrl);

    // Si ya había una inscripción pendiente/cancelada para esta patente, se
    // reemplaza; una "activa" también se puede re-inscribir (ej. cambiar de
    // tarjeta), y en ese caso el estado NO se toca — ver
    // conservaTarjetaAlReinscribir. El upsert va por `patente`, que es lo que la fila representa
    // (un ciclo de cobro) y lo que tiene el índice único — `username` dejó de
    // ser único al permitir que varias patentes compartan una tarjeta (ver
    // migración 0090).
    //
    // `username` NO se toca acá aunque start() ya se llamó con la patente: si
    // esta fila venía usando la tarjeta compartida de otro auto y el cliente
    // abandona Transbank, tiene que seguir cobrable con el par (username,
    // tbkUser) viejo. Lo reescribe /inscripcion/retorno recién cuando llega
    // el tbkUser nuevo, que es cuando los dos campos cambian juntos.
    const [existente] = await db
      .select()
      .from(suscripcionesOneclick)
      .where(eq(suscripcionesOneclick.patente, patente))
      .limit(1);

    // Cambiar la tarjeta de una suscripción que ya cobra no la puede apagar: se
    // conserva el estado y la inscripción en vuelo la marca el token, que es lo
    // único que el callback necesita para encontrar la fila. El bit de
    // soloGuardar viaja pegado al token porque el estado ya no lo lleva (ver
    // esInscripcionSoloTarjeta). Sin esto, el cliente que abandonaba Transbank
    // quedaba en "pendiente" —tarjeta invisible en Mi Cuenta, cron sin cobrar—
    // y si volvía con un rechazo, en "cancelada" (5 suscripciones así en
    // sep-2026). Lo mismo que ya esquivaba /api/cliente/mi-cuenta/cobrar-oferta
    // por su lado, ahora vale para todas las puertas.
    const conservaTarjeta = conservaTarjetaAlReinscribir(existente);

    // X3 y X5 son uno u otro: una tarjeta guardada (activa, pausada o
    // suspendida) no se cambia de plan desde acá. Este endpoint es público y
    // pide solo la patente, y el plan se escribe ANTES de que Transbank
    // confirme nada: sin este corte, cualquiera le cambiaba el plan a la
    // tarjeta suspendida de otro y la reactivación le cobraba ese plan.
    // "Solo guardar tarjeta" no contrata nada, así que no cuenta.
    // Tampoco la de solo compras: no cobra ningún plan (ver soloCompras), y
    // contratar uno con tarjeta nueva es justo lo que se le ofrece.
    const cambiaDePlan =
      !body.soloGuardar && conservaTarjeta && !existente!.soloCompras && planDeSuscripcion(existente!.plan) !== planElegido;
    if (cambiaDePlan) {
      return NextResponse.json(
        {
          error: `Esta patente ya tiene cobro automático del ${planDeSuscripcion(existente!.plan)}. Para cambiarte al ${planElegido}, primero cancela tu plan actual desde Mi Cuenta.`,
        },
        { status: 409 }
      );
    }
    // null para el X5: así queda igual que las suscripciones de siempre.
    const planColumna = planElegido === PLAN_X3 ? PLAN_X3 : null;

    const idSuscripcion = existente?.id ?? uid();
    if (existente) {
      await db
        .update(suscripcionesOneclick)
        .set({
          // El correo de una tarjeta que ya cobra no se toca: este endpoint es
          // público y pide solo la patente (va pintada en el auto), así que
          // cualquiera podía poner el suyo y quedarse con los avisos de cobro
          // y, vía aplicarPagoAprobado, con el acceso a Mi Cuenta de una ficha
          // sin correo. Una fila sin tarjeta viva no tiene nada que robar.
          ...(conservaTarjeta ? {} : { email }),
          // Mismo criterio que el correo; además, aplicarPagoAprobado solo lo
          // usa para rellenar una ficha sin teléfono, nunca para pisarlo.
          ...(conservaTarjeta || !telefono ? {} : { telefono }),
          tokenInscripcion: conservaTarjeta && body.soloGuardar ? respuesta.token + MARCA_SOLO_TARJETA : respuesta.token,
          ...(conservaTarjeta ? {} : { estado: estadoPendiente }),
          // "Mis tarjetas" solo cambia el medio de pago: no toca el plan. Una
          // compra de tickets tampoco contrata nada.
          // Una compra (que nunca llega sobre una tarjeta viva) deja la fila sin
          // el plan de una baja anterior: si después paga un plan con esta
          // tarjeta, que cobre el que elija y no ese.
          ...(body.soloGuardar ? {} : compra ? { plan: null } : { plan: planColumna }),
          // Siempre se escribe: una inscripción de otra puerta borra la compra
          // que quedó colgada de un intento abandonado.
          compraPendiente: compra ?? null,
          operadorQr,
          actualizadoEn: new Date().toISOString(),
        })
        .where(eq(suscripcionesOneclick.id, existente.id));
    } else {
      await db.insert(suscripcionesOneclick).values({
        id: idSuscripcion,
        patente,
        username: patente,
        email,
        telefono,
        tokenInscripcion: respuesta.token,
        estado: estadoPendiente,
        plan: body.soloGuardar || compra ? null : planColumna,
        compraPendiente: compra ?? null,
        operadorQr,
      });
    }

    // "Mis tarjetas" no es una compra. El cron de renovación tampoco hereda
    // esta marca: solo se une a la venta del primer cobro, al volver.
    if (!body.soloGuardar) await guardarAtribucionPendiente(request, { suscripcionId: idSuscripcion });

    // La API de Transbank devuelve el campo en snake_case ("url_webpay"), a
    // diferencia de Webpay Plus Transaction.create() que devuelve "url".
    return NextResponse.json({ url: respuesta.url_webpay, token: respuesta.token });
  } catch (error) {
    console.error("Error en /api/pagos/oneclick/inscribir", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
