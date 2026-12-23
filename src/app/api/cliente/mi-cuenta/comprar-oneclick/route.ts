import { NextRequest, NextResponse } from "next/server";
import { isValidPatente, MENSAJE_PAGO_NON_GRATO, normPlate } from "@/lib/helpers";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { buscarClientePorPatente } from "@/lib/dataAccess/clientes";
import { cobrarCompraOneclick, ErrorCompraOneclick, esConceptoCompraOneclick } from "@/lib/pagos";
import { clienteIp, rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";

const LIMITE_REQUESTS = 10;
const VENTANA_MS = 5 * 60 * 1000;

// Compra de un toque desde Mi Cuenta: el lavado único o un pack de tickets,
// cobrado contra la tarjeta que la patente ya tiene inscrita en Oneclick, sin
// pasar por la pantalla de Transbank (ver cobrarCompraOneclick). Sin tarjeta
// activa, useOfertaPlan manda a Webpay como siempre.
//
// Cobrar sin que el cliente escriba su tarjeta exige sesión: solo la dueña de
// la ficha (verificada por código al correo) puede gastar la tarjeta guardada.
export async function POST(request: NextRequest) {
  try {
    if (await rateLimited(`comprar-oneclick:${clienteIp(request)}`, LIMITE_REQUESTS, VENTANA_MS)) {
      return NextResponse.json({ error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
    }

    const sesion = await leerSesionCliente();
    if (!sesion) {
      return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    }

    let body: { patente?: string; tipo?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
    }

    const patente = normPlate(body.patente);
    if (!isValidPatente(patente)) {
      return NextResponse.json({ error: "Patente inválida" }, { status: 400 });
    }
    if (!esConceptoCompraOneclick(body.tipo)) {
      return NextResponse.json({ error: "Producto inválido" }, { status: 400 });
    }

    const cliente = await buscarClientePorPatente(patente);
    if (!cliente || !sesion.clienteIds.includes(cliente.id)) {
      return NextResponse.json({ error: "Esa patente no pertenece a tu cuenta" }, { status: 403 });
    }
    if (cliente.nonGrato) {
      return NextResponse.json({ error: MENSAJE_PAGO_NON_GRATO }, { status: 403 });
    }

    try {
      const { estado } = await cobrarCompraOneclick({ patente, concepto: body.tipo, emailSesion: sesion.email });
      return NextResponse.json({ ok: true, estado });
    } catch (error) {
      if (error instanceof ErrorCompraOneclick) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      console.error("No se pudo cobrar la compra de un toque", patente, body.tipo, error);
      return NextResponse.json({ error: "No se pudo cobrar la tarjeta. Intenta de nuevo en unos minutos." }, { status: 500 });
    }
  } catch (error) {
    console.error("Error en /api/cliente/mi-cuenta/comprar-oneclick", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
