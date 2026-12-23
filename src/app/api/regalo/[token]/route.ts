import { NextRequest, NextResponse } from "next/server";
import { origenValido } from "@/lib/csrf";
import { registrarPatenteEnvio } from "@/lib/enviosTickets";
import { patenteValida } from "@/lib/enviosTickets/textos";
import { clienteIp, rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";

// /regalo/[token]: quien recibió tickets escribe su patente. Pública a
// propósito: el token del link (96 bits al azar) es la llave.
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (!origenValido(request)) return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  const token = (await params).token;
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(token)) return NextResponse.json({ ok: false, error: "Este link no existe" }, { status: 404 });
  if (
    (await rateLimited(`regalo:${clienteIp(request)}`, 30, 10 * 60 * 1000)) ||
    (await rateLimited(`regalo-link:${token}`, 10, 10 * 60 * 1000))
  ) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: { patente?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  const patente = patenteValida(body.patente);
  if (!patente) return NextResponse.json({ ok: false, error: "Revisa la patente: por ejemplo ABCD12" }, { status: 400 });

  try {
    const r = await registrarPatenteEnvio(token, patente);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status ?? 400 });
    return NextResponse.json({ ok: true, patente: r.patente, cantidad: r.cantidad });
  } catch (error) {
    console.error("Error registrando patente de tickets recibidos", error);
    return NextResponse.json({ ok: false, error: "Error de servidor, intenta de nuevo" }, { status: 500 });
  }
}
