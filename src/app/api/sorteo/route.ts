import { NextRequest, NextResponse } from "next/server";
import { origenValido } from "@/lib/csrf";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { COOKIE_ATRIBUCION, parsearAtribucion, toqueVigente } from "@/lib/atribucion/visita";
import { inscribirEnSorteo, type OrigenSorteo } from "@/lib/sorteo/registro";

export const runtime = "nodejs";

/** Última marca de campaña de la visita (la que dejó CapturaAtribucion), la
 * misma con la que se cuentan las ventas web. Sin marca, null. */
function origenDeLaVisita(request: NextRequest): OrigenSorteo | null {
  const ahora = Date.now();
  const guardada = parsearAtribucion(request.cookies.get(COOKIE_ATRIBUCION)?.value, ahora);
  const t = toqueVigente(guardada?.ultima, ahora);
  if (!t) return null;
  return {
    utmSource: t.utm_source ?? null,
    utmMedium: t.utm_medium ?? null,
    utmCampaign: t.utm_campaign ?? null,
    utmContent: t.utm_content ?? null,
    fbclid: t.fbclid ?? null,
  };
}

// Inscripción al sorteo desde /sorteo (ver inscribirEnSorteo). Pública a
// propósito y sin código: el sorteo nunca modifica una ficha que ya existe.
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
    }, origenDeLaVisita(request));
    return NextResponse.json(resultado);
  } catch (error) {
    console.error("Error inscribiendo en el sorteo", error);
    return NextResponse.json({ estado: "error", error: "Error de servidor, intenta de nuevo" }, { status: 500 });
  }
}
