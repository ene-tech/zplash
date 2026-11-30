import { NextRequest, NextResponse } from "next/server";
import { destinoLinkCorto } from "@/lib/atribucion/linksCortos";

export const dynamic = "force-dynamic";

// zplash.cl/c/x5 y /c/x3. 302 a propósito: un 301 quedaría cacheado con los
// UTMs de la primera vez y el mismo link no serviría para un correo distinto.
export async function GET(request: NextRequest, contexto: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await contexto.params;
  const destino = destinoLinkCorto(codigo, request.nextUrl.searchParams);
  if (!destino) return new NextResponse("No encontrado", { status: 404 });

  const respuesta = NextResponse.redirect(new URL(destino, request.nextUrl.origin), 302);
  respuesta.headers.set("Cache-Control", "no-store");
  respuesta.headers.set("X-Robots-Tag", "noindex");
  return respuesta;
}
