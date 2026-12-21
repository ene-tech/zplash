import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes } from "@/db/schema";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { origenValido } from "@/lib/csrf";
import { limpiarAlias, normPlate } from "@/lib/helpers";
import { clienteIp, rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";

// Alias de una patente de la cuenta ("Camioneta de Pedro"), desde la tarjeta
// del vehículo en Mi Cuenta: { patente, alias }. Alias vacío = sin alias.
// Pedido del dueño, 21-dic-2026, para clientes con flota.
//
// Solo toca una ficha que esté en la sesión firmada y siga con el correo de la
// sesión (un vehículo quitado de la cuenta deja de calzar aunque la cookie
// vieja todavía lo nombre).
export async function POST(request: NextRequest) {
  if (!origenValido(request)) {
    return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  }
  const sesion = await leerSesionCliente();
  if (!sesion) {
    return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  }
  if (await rateLimited(`alias-vehiculo:${clienteIp(request)}`, 30, 10 * 60 * 1000)) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: { patente?: unknown; alias?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  const patente = normPlate(typeof body.patente === "string" ? body.patente : "");
  if (!patente || !sesion.clienteIds.length) {
    return NextResponse.json({ ok: false, error: "Datos inválidos" }, { status: 400 });
  }
  const alias = limpiarAlias(body.alias);

  try {
    const cambiadas = await getDb()
      .update(clientes)
      .set({ alias })
      .where(
        and(
          inArray(clientes.id, sesion.clienteIds),
          eq(clientes.patente, patente),
          sql`lower(${clientes.email}) = ${sesion.email.toLowerCase()}`
        )
      )
      .returning({ id: clientes.id });
    if (!cambiadas.length) {
      return NextResponse.json({ ok: false, error: "Esa patente no está en tu cuenta" }, { status: 404 });
    }
  } catch (error) {
    console.error("Mi Cuenta: no se pudo guardar el alias", patente, error);
    return NextResponse.json({ ok: false, error: "No se pudo guardar el alias" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, alias });
}
