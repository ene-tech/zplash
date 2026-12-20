import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { citas, pagosWebpay, pagosWebpayItems } from "@/db/schema";
import { leerPagoCita } from "@/lib/agendaPagoToken";
import { guardarAtribucionPendiente } from "@/lib/atribucion/guardar";
import { buscarClientePorPatente } from "@/lib/dataAccess/clientes";
import { MENSAJE_PAGO_NON_GRATO } from "@/lib/helpers";
import { resolverDocumento } from "@/lib/pagos/documentoCompra";
import { citaYaCobrada, TIPO_PAGO_CITA } from "@/lib/pagos/pagoCitaAgendada";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { webpayTransaction } from "@/lib/transbank";

export const runtime = "nodejs";

// Pagar online, si el cliente quiere, la hora que acaba de agendar en
// /servicios/[id] (pedido del dueño, 19-dic-2026). La cita ya está tomada: acá
// solo se abre el pago, y si no se completa la hora sigue en pie y se paga en
// el local. Qué cita y cuánto salen del token firmado al reservar (ver
// @/lib/agendaPagoToken), nunca del navegador. El retorno es el de siempre
// (/api/pagos/webpay/retorno → aplicarRetornoWebpay → ligarPagoACita).
export async function POST(request: NextRequest) {
  try {
    if (await rateLimited(`pagos-crear-cita:${clienteIp(request)}`, 10, 5 * 60 * 1000)) {
      return NextResponse.json({ error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const pago = leerPagoCita(typeof body?.token === "string" ? body.token : "");
    if (!pago) {
      return NextResponse.json({ error: "Pasó el tiempo para pagar online. Tu hora sigue agendada: pagas en el local." }, { status: 400 });
    }
    const { doc, error: errorDocumento } = resolverDocumento(body);
    if (errorDocumento) return NextResponse.json({ error: errorDocumento }, { status: 400 });

    const db = getDb();
    const [cita] = await db
      .select({ patente: citas.patente, telefono: citas.telefono, estado: citas.estado })
      .from(citas)
      .where(eq(citas.id, pago.citaId))
      .limit(1);
    if (!cita || cita.estado === "cancelada") {
      return NextResponse.json({ error: "Esta hora ya no está agendada. Escríbenos por WhatsApp." }, { status: 409 });
    }
    if ((await buscarClientePorPatente(cita.patente))?.nonGrato) {
      return NextResponse.json({ error: MENSAJE_PAGO_NON_GRATO }, { status: 403 });
    }
    // Intentos anteriores de pagar esta misma hora: si uno ya cobró, o si
    // Transbank lo cobró y todavía no lo registramos (lo resuelve
    // /api/pagos/webpay/conciliar), no se abre un segundo cobro.
    const previos = await db
      .select({ estado: pagosWebpay.estado, token: pagosWebpay.token })
      .from(pagosWebpay)
      .where(
        and(
          eq(pagosWebpay.tipo, TIPO_PAGO_CITA),
          eq(pagosWebpay.servicioId, pago.citaId),
          inArray(pagosWebpay.estado, ["aprobada", "iniciada"])
        )
      );
    if (previos.some((p) => p.estado === "aprobada")) {
      return NextResponse.json({ error: "Esta hora ya está pagada." }, { status: 409 });
    }
    // El mesón cobra sobre esta misma cita (ver registrarServicioAdicional).
    if (await citaYaCobrada(pago.citaId)) {
      return NextResponse.json({ error: "Esta hora ya se cobró en el local." }, { status: 409 });
    }
    for (const { token } of previos) {
      const enTransbank = token ? await webpayTransaction().status(token).catch(() => null) : null;
      if (enTransbank?.status === "AUTHORIZED") {
        return NextResponse.json(
          { error: "Estamos confirmando el pago que ya hiciste, así que no lo repitas. Tu hora sigue agendada." },
          { status: 409 }
        );
      }
    }

    // Mismo esquema que webpay/crear, con otro prefijo: cabe en los 26
    // caracteres que exige Transbank.
    const buyOrder = "wc" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    const sessionId = "s" + Date.now();
    await db.insert(pagosWebpay).values({
      buyOrder,
      sessionId,
      patente: cita.patente,
      tipo: TIPO_PAGO_CITA,
      servicioId: pago.citaId,
      monto: pago.precio,
      estado: "iniciada",
      telefono: cita.telefono,
    });
    // Un solo ítem aunque vayan dos servicios: una venta, una boleta o factura
    // y una sola devolución (Transbank no acepta dos parciales por pago).
    await db.insert(pagosWebpayItems).values({
      id: `${buyOrder}-0`,
      buyOrder,
      tipo: TIPO_PAGO_CITA,
      servicioId: pago.citaId,
      nombre: pago.servicio,
      monto: pago.precio,
      ...doc,
    });

    const returnUrl = new URL("/api/pagos/webpay/retorno", request.nextUrl.origin).toString();
    const respuesta = await webpayTransaction().create(buyOrder, sessionId, pago.precio, returnUrl);
    await db.update(pagosWebpay).set({ token: respuesta.token }).where(eq(pagosWebpay.buyOrder, buyOrder));
    await guardarAtribucionPendiente(request, { buyOrder });
    return NextResponse.json({ url: respuesta.url, token: respuesta.token });
  } catch (error) {
    console.error("Error en /api/pagos/webpay/crear-cita", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
