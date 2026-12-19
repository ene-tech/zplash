import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { conjuntoParaAgendar, disponibilidadWeb, esTamano } from "@/lib/dataAccess/agendaWeb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Horas libres para agendar un servicio adicional desde /servicios/[id]: el
// precio y la duración dependen del tamaño del auto, así que se piden juntos.
// Público y de solo lectura; la hora se vuelve a validar al reservar
// (/api/agenda/reservar, sin pago desde el 18-dic-2026). El camino con pago
// (tipo "servicio" en webpay/crear) queda en el código pero la página ya no lo usa.
export async function GET(request: NextRequest) {
  const servicioId = request.nextUrl.searchParams.get("servicio") ?? "";
  const tamano = request.nextUrl.searchParams.get("tamano");
  if (!esTamano(tamano)) return NextResponse.json({ error: "Tamaño inválido" }, { status: 400 });
  try {
    const db = getDb();
    const servicio = await conjuntoParaAgendar(db, servicioId, tamano, request.nextUrl.searchParams.get("adicional"));
    if (!servicio) return NextResponse.json({ error: "Servicio no disponible" }, { status: 404 });
    const dias = await disponibilidadWeb(db, servicio.duracion);
    return NextResponse.json({ precio: servicio.precio, duracion: servicio.duracion, dias }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Error en /api/pagos/agenda", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
