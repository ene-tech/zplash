import { NextRequest, NextResponse } from "next/server";
import { and, inArray, isNotNull, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes } from "@/db/schema";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { origenValido } from "@/lib/csrf";
import { enviarTickets } from "@/lib/enviosTickets";
import { limpiarDestinatario } from "@/lib/enviosTickets/textos";
import { rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";

// "Regalar / asignar" de Mis tickets: manda tickets libres de un pack de la
// cuenta a otra persona, que recibe correo + SMS con el link para registrar
// su patente (ver enviarTickets). Solo tickets del correo de la sesión.
export async function POST(request: NextRequest) {
  if (!origenValido(request)) return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  const sesion = await leerSesionCliente();
  if (!sesion) return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  // Cada envío es un correo y un SMS pagado: tope por cuenta.
  if (await rateLimited(`enviar-tickets:${sesion.email.toLowerCase()}`, 20, 60 * 60 * 1000)) {
    return NextResponse.json({ ok: false, error: "Demasiados envíos seguidos, espera un rato" }, { status: 429 });
  }

  let body: { loteId?: unknown; cantidad?: unknown; nombre?: unknown; email?: unknown; telefono?: unknown; regalo?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  const destinatario = limpiarDestinatario(body, sesion.email);
  if (!destinatario.ok) return NextResponse.json({ ok: false, error: destinatario.error }, { status: 400 });

  // El nombre de quien manda sale de su ficha, no del formulario: es lo que
  // dice "de parte de" en el correo.
  const [ficha] = sesion.clienteIds.length
    ? await getDb()
        .select({ nombre: clientes.nombre })
        .from(clientes)
        .where(and(inArray(clientes.id, sesion.clienteIds), isNotNull(clientes.nombre), ne(clientes.nombre, "")))
        .limit(1)
    : [];

  try {
    const r = await enviarTickets({
      emailSesion: sesion.email,
      nombreSesion: ficha?.nombre ?? null,
      loteId: typeof body.loteId === "string" ? body.loteId.trim() : "",
      cantidad: typeof body.cantidad === "number" ? body.cantidad : Number(body.cantidad),
      destinatario: destinatario.datos,
      regalo: body.regalo === true,
    });
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status ?? 400 });
    return NextResponse.json({ ok: true, id: r.id, cantidad: r.cantidad });
  } catch (error) {
    console.error("Error enviando tickets", error);
    return NextResponse.json({ ok: false, error: "Error de servidor, intenta de nuevo" }, { status: 500 });
  }
}
