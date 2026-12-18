import { NextRequest, NextResponse } from "next/server";
import { origenValido } from "@/lib/csrf";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { inscribirEnSorteo } from "@/lib/sorteo/registro";

export const runtime = "nodejs";

// Inscripción al sorteo desde /sorteo (ver inscribirEnSorteo). Pública a
// propósito: lo que protege la ficha es el código que llega al correo.
export async function POST(request: NextRequest) {
  if (!origenValido(request)) return NextResponse.json({ estado: "error", error: "Origen no permitido" }, { status: 403 });
  if (await rateLimited(`sorteo:${clienteIp(request)}`, 20, 10 * 60 * 1000)) {
    return NextResponse.json({ estado: "error", error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ estado: "error", error: "JSON inválido" }, { status: 400 });
  }
  const texto = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");
  if (body.acepto !== true) {
    return NextResponse.json({ estado: "error", error: "Para participar tienes que aceptar las bases del sorteo." });
  }

  try {
    const resultado = await inscribirEnSorteo({
      nombre: texto(body.nombre),
      email: texto(body.email),
      telefono: texto(body.telefono),
      patente: texto(body.patente),
      solicitudId: texto(body.solicitudId) || undefined,
      codigoVerificacion: texto(body.codigoVerificacion) || undefined,
    });
    return NextResponse.json(resultado);
  } catch (error) {
    console.error("Error inscribiendo en el sorteo", error);
    return NextResponse.json({ estado: "error", error: "Error de servidor, intenta de nuevo" }, { status: 500 });
  }
}
