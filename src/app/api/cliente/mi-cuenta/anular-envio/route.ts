import { NextRequest, NextResponse } from "next/server";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { origenValido } from "@/lib/csrf";
import { anularEnvio } from "@/lib/enviosTickets";

export const runtime = "nodejs";

// Anula un envío de tickets que el destinatario todavía no registró: los
// tickets sin usar vuelven a la cuenta de quien los mandó (ver anularEnvio).
export async function POST(request: NextRequest) {
  if (!origenValido(request)) return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  const sesion = await leerSesionCliente();
  if (!sesion) return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });

  let body: { id?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return NextResponse.json({ ok: false, error: "Falta el envío" }, { status: 400 });

  try {
    const r = await anularEnvio(sesion.email, id);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status ?? 400 });
    return NextResponse.json({ ok: true, devueltos: r.devueltos });
  } catch (error) {
    console.error("Error anulando envío de tickets", id, error);
    return NextResponse.json({ ok: false, error: "Error de servidor, intenta de nuevo" }, { status: 500 });
  }
}
