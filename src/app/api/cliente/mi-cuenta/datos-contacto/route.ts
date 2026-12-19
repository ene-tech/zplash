import { NextRequest, NextResponse } from "next/server";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { cambiarNombreCuenta, cambiarTelefonoCuenta } from "@/lib/cliente/cambiarContacto";
import { buscarClientesPorEmail } from "@/lib/dataAccess/clientes";
import { origenValido } from "@/lib/csrf";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { datosFaltantesSorteo } from "@/lib/sorteo/datosCompletos";
import { sorteoAbierto } from "@/lib/sorteo/config";
import { TELEFONO_FORMATO_MSG, esNombreVacio, formatTelefono, isValidTelefono } from "@/lib/helpers";

export const runtime = "nodejs";

// "Mis datos" del portal cliente (ver @/lib/cliente/cambiarContacto):
// { telefono } o { nombre, nombreAnterior }. El correo NO se cambia desde el portal (pedido del
// dueño, 19-dic-2026): es la credencial de la cuenta.

// Más suelto que limpiarNombre del sorteo: acá va también el nombre de empresas
// ("Transportes 3G & Cía."), y no se puede guardar mutilado sin avisar.
function limpiarNombreCuenta(nombre: string): string {
  return nombre
    .replace(/[^\p{L}\p{M}\p{N}'’.,&/() -]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export async function POST(request: NextRequest) {
  if (!origenValido(request)) {
    return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  }
  const sesion = await leerSesionCliente();
  if (!sesion) {
    return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  }
  if (await rateLimited(`datos-contacto:${clienteIp(request)}`, 10, 10 * 60 * 1000)) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: { telefono?: unknown; nombre?: unknown; nombreAnterior?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  if (!sesion.clienteIds.length) {
    return NextResponse.json({ ok: false, error: "Tu sesión expiró, vuelve a entrar" }, { status: 401 });
  }

  let cambio: { telefono: string } | { nombre: string };
  const nombreAnterior = typeof body.nombreAnterior === "string" ? body.nombreAnterior : "";
  if (typeof body.telefono === "string") {
    const telefono = formatTelefono(body.telefono);
    if (!telefono || !isValidTelefono(telefono)) {
      return NextResponse.json({ ok: false, error: TELEFONO_FORMATO_MSG }, { status: 400 });
    }
    cambio = { telefono };
  } else if (typeof body.nombre === "string") {
    const nombre = limpiarNombreCuenta(body.nombre);
    if (nombre.replace(/[^\p{L}]/gu, "").length < 2 || esNombreVacio(nombre)) {
      return NextResponse.json({ ok: false, error: "Escribe tu nombre" }, { status: 400 });
    }
    cambio = { nombre };
  } else {
    return NextResponse.json({ ok: false, error: "Datos inválidos" }, { status: 400 });
  }

  // Sorteo: todo cliente con nombre, correo y celular buenos participa solo.
  // Si este dato completa una ficha que no lo estaba, se le dice.
  const fichas = sorteoAbierto()
    ? (await buscarClientesPorEmail(sesion.email)).filter((c) => sesion.clienteIds.includes(c.id) && !c.nonGrato)
    : [];
  const completaAntes = fichas.some((c) => !datosFaltantesSorteo(c).length);
  const ok =
    "telefono" in cambio
      ? await cambiarTelefonoCuenta(sesion.email, sesion.clienteIds, cambio.telefono)
      : await cambiarNombreCuenta(sesion.email, sesion.clienteIds, cambio.nombre, nombreAnterior);
  if (!ok) return NextResponse.json({ ok: false, error: "No se pudo guardar el cambio" }, { status: 500 });
  const sorteo = !completaAntes && fichas.some((c) => !datosFaltantesSorteo({ ...c, ...cambio }).length);
  return NextResponse.json({ ok: true, ...cambio, sorteo });
}
