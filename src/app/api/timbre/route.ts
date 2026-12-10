import { after, NextRequest, NextResponse } from "next/server";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { sesionActual } from "@/lib/session";
import { crearLlamadoTimbre, listarLlamadosPendientes, marcarLlamadoAtendido } from "@/lib/timbre/llamados";
import { nombreZonaTimbre } from "@/lib/timbre/zonas";

export const runtime = "nodejs";

// POST público: lo llama el botón de zplash.cl/timbre/<zona>. El tope es por
// conexión y zona, y holgado: en el local muchos celulares salen por la misma
// IP de la compañía (CGNAT). Los toques repetidos de una misma persona ya se
// juntan en un llamado (crearLlamadoTimbre); esto solo frena a quien lo deja
// sonando a propósito.
const LIMITE = 30;
const VENTANA_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  let body: { zona?: unknown; patente?: unknown; mensaje?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Datos inválidos" }, { status: 400 });
  }

  const zona = typeof body.zona === "string" ? body.zona : "";
  if (!nombreZonaTimbre(zona)) {
    return NextResponse.json({ ok: false, error: "Este QR no es válido" }, { status: 400 });
  }

  if (await rateLimited(`timbre:${clienteIp(request)}:${zona}`, LIMITE, VENTANA_MS)) {
    return NextResponse.json(
      { ok: false, error: "No pudimos avisar desde este celular. Acércate al mesón y te atendemos." },
      { status: 429 }
    );
  }

  const patente =
    typeof body.patente === "string" ? body.patente.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || null : null;
  const mensaje = typeof body.mensaje === "string" ? body.mensaje.trim().slice(0, 200) || null : null;

  try {
    const avisar = await crearLlamadoTimbre({ zona, patente, mensaje });
    // El push sale después de responder: el cliente no espera a los celulares.
    if (avisar) after(avisar);
  } catch (error) {
    console.error("Error grabando llamado del timbre", error);
    return NextResponse.json({ ok: false, error: "No pudimos avisar. Acércate al mesón y te atendemos." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

// GET y PATCH: el panel (TimbreAlerta). Route handler y no Server Action
// porque las Server Actions del cliente van en fila, y una consulta cada 5 s
// trabaría los commits del mesón en celulares lentos. 401 = sesión vencida,
// para que el panel avise que el timbre dejó de sonar.
export async function GET() {
  if (!(await sesionActual())) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, llamados: await listarLlamadosPendientes() });
}

export async function PATCH(request: NextRequest) {
  const sesion = await sesionActual();
  if (!sesion) return NextResponse.json({ ok: false }, { status: 401 });
  let id: unknown;
  try {
    ({ id } = await request.json());
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (typeof id !== "string" || !id) return NextResponse.json({ ok: false }, { status: 400 });
  await marcarLlamadoAtendido(id, sesion.nombre);
  return NextResponse.json({ ok: true });
}
