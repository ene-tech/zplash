import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { otpsCliente } from "@/db/schema";
import { buscarClientesPorEmail, vincularPatenteACuenta } from "@/lib/dataAccess/clientes";
import { crearSesionCliente } from "@/lib/auth/clienteSession";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { origenValido } from "@/lib/csrf";
import { PATENTE_FORMATO_MSG, TELEFONO_FORMATO_MSG, isValidPatente, normPlate, telefonoE164 } from "@/lib/helpers";
import bcrypt from "bcryptjs";

export const runtime = "nodejs";

const LIMITE_IP = 15;
const VENTANA_IP_MS = 10 * 60 * 1000;
const LIMITE_INTENTOS_CODIGO = 5;

export async function POST(request: NextRequest) {
  if (!origenValido(request)) {
    return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  }
  if (await rateLimited(`cliente-otp-verificar:${clienteIp(request)}`, LIMITE_IP, VENTANA_IP_MS)) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: { solicitudId?: unknown; codigo?: unknown; nombre?: unknown; patente?: unknown; telefono?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }

  // `solicitudId` (el id de la fila de otpsCliente que devolvió
  // otp/solicitar) en vez del correo: así la respuesta de solicitar no tiene
  // que revelar a qué dirección se mandó el código — antes la mandaba en
  // limpio justamente para poder reenviarla acá. De paso desaparece la
  // ambigüedad del "último código sin usar de este correo": se verifica
  // contra la solicitud exacta que originó el código.
  const solicitudId = typeof body.solicitudId === "string" ? body.solicitudId.trim() : "";
  const codigo = typeof body.codigo === "string" ? body.codigo.trim() : "";
  if (!solicitudId || !/^\d{6}$/.test(codigo)) {
    return NextResponse.json({ ok: false, error: "Datos inválidos" }, { status: 400 });
  }

  // Registro de cliente nuevo (ver otp/solicitar): la ficha se crea recién acá,
  // después de comprobar que el código llegó al correo que la persona declaró
  // — antes de eso no hay nada verificado que justifique escribir en la base.
  const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
  const patente = normPlate(typeof body.patente === "string" ? body.patente : "");
  const esRegistro = !!nombre;
  if (esRegistro && !isValidPatente(patente)) {
    return NextResponse.json({ ok: false, error: PATENTE_FORMATO_MSG }, { status: 400 });
  }
  // Celular obligatorio en el registro (pedido del dueño, 21-dic-2026): sin él
  // no hay SMS ni el bot de WhatsApp reconoce al cliente, que busca la ficha por
  // clientes.telefono. Se valida antes de gastar el código, como la patente.
  const telefono = esRegistro ? telefonoE164(typeof body.telefono === "string" ? body.telefono : "") : null;
  if (esRegistro && !telefono) {
    return NextResponse.json({ ok: false, error: TELEFONO_FORMATO_MSG }, { status: 400 });
  }

  const db = getDb();
  let fila: typeof otpsCliente.$inferSelect | undefined;
  try {
    // El intento se cuenta antes de comparar y en un solo UPDATE: con requests
    // en paralelo no se pasa del límite (mismo patrón que datos-contacto).
    [fila] = await db
      .update(otpsCliente)
      .set({ intentos: sql`${otpsCliente.intentos} + 1` })
      .where(
        and(
          eq(otpsCliente.id, solicitudId),
          isNull(otpsCliente.usadoEn),
          sql`${otpsCliente.intentos} < ${LIMITE_INTENTOS_CODIGO}`,
          sql`${otpsCliente.expiraEn} > now()`
        )
      )
      .returning();
  } catch (error) {
    console.error("Error consultando código OTP", error);
    return NextResponse.json({ ok: false, error: "Error de servidor" }, { status: 500 });
  }

  if (!fila) {
    return NextResponse.json({ ok: false, error: "Código inválido o expirado, solicita uno nuevo" }, { status: 400 });
  }
  // El correo sale de la fila, no del cuerpo del request: es el que resolvió
  // otp/solicitar (por patente o por correo) y el único al que se mandó este
  // código, así que no hay forma de verificar un código contra otra cuenta.
  const email = fila.email;

  const coincide = await bcrypt.compare(codigo, fila.codigoHash);
  if (!coincide) {
    return NextResponse.json({ ok: false, error: "Código incorrecto" }, { status: 400 });
  }

  const [consumido] = await db
    .update(otpsCliente)
    .set({ usadoEn: new Date().toISOString() })
    .where(and(eq(otpsCliente.id, fila.id), isNull(otpsCliente.usadoEn)))
    .returning({ id: otpsCliente.id });
  if (!consumido) {
    return NextResponse.json({ ok: false, error: "Código inválido o expirado, solicita uno nuevo" }, { status: 400 });
  }

  const clientesEncontrados = await buscarClientesPorEmail(email);
  const ids = clientesEncontrados.map((c) => c.id);

  if (esRegistro) {
    // vincularPatenteACuenta crea la ficha o reclama una huérfana (un alta por
    // WhatsApp o del mostrador que nunca tuvo correo, que es justamente el
    // cliente que llega acá a registrarse); con dueño activo devuelve error.
    const vinculo = await vincularPatenteACuenta(patente, nombre, email, "Portal Cliente (Registro)", { telefono: telefono ?? undefined });
    if (!vinculo.ok) {
      return NextResponse.json({ ok: false, error: vinculo.error }, { status: 409 });
    }
    if (!ids.includes(vinculo.clienteId)) ids.push(vinculo.clienteId);
  } else if (!ids.length) {
    return NextResponse.json({ ok: false, error: "Este correo ya no está asociado a ningún vehículo" }, { status: 404 });
  }

  await crearSesionCliente(ids, email);
  return NextResponse.json({ ok: true });
}
