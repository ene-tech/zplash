import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { enSantiago, hhmmDeMinutos } from "@/lib/agendaWeb";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { origenValido } from "@/lib/csrf";
import { disponibilidadWeb } from "@/lib/dataAccess/agendaWeb";
import { cambiarHoraCita, cancelarCita, citaGestionable, type DuenoCita, type MotivoCita } from "@/lib/dataAccess/citasCliente";
import { getClientesByIds } from "@/lib/dataAccess/clientes";
import { rateLimited } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MENSAJE: Record<MotivoCita, string> = {
  no_existe: "No encontramos esta hora en tu cuenta.",
  ya_no: "Esta hora ya no se puede cambiar desde la app. Escríbenos por WhatsApp.",
  ocupada: "Esa hora se acaba de ocupar. Elige otra.",
  otro_celular: "Esta hora se agendó con otro celular. Escríbenos por WhatsApp para cambiarla o cancelarla.",
  pagada: "Esta hora ya está pagada. Escríbenos por WhatsApp para cancelarla y devolverte el dinero.",
};
const rechazo = (motivo: MotivoCita) => NextResponse.json({ error: MENSAJE[motivo], motivo }, { status: motivo === "no_existe" ? 404 : 409 });

async function cuenta(): Promise<(DuenoCita & { email: string }) | null> {
  const sesion = await leerSesionCliente();
  if (!sesion) return null;
  const fichas = await getClientesByIds(sesion.clienteIds);
  return { email: sesion.email, clienteIds: sesion.clienteIds, patentes: fichas.map((f) => f.patente).filter(Boolean), telefonos: fichas.map((f) => f.telefono) };
}

/** Horas libres para mover esta cita: con la duración que ya tiene y sin que
 * ella misma se estorbe. La hora actual no se ofrece. */
export async function GET(request: NextRequest) {
  try {
    const dueno = await cuenta();
    if (!dueno) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    const db = getDb();
    const r = await citaGestionable(db, request.nextUrl.searchParams.get("id") ?? "", dueno);
    if (!r.ok) return rechazo(r.motivo);
    const { id, duracionMinutos, fechaHora } = r.cita;
    const actual = enSantiago(fechaHora);
    const dias = (await disponibilidadWeb(db, duracionMinutos, new Date(), id))
      .map((d) => (d.fecha === actual.fecha ? { ...d, horas: d.horas.filter((h) => h !== hhmmDeMinutos(actual.minutos)) } : d))
      .filter((d) => d.horas.length > 0);
    return NextResponse.json({ duracion: duracionMinutos, dias }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Error en GET /api/cliente/mi-cuenta/cita", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}

/** { id, accion: "cambiar", fecha, hora } o { id, accion: "cancelar" }. */
export async function POST(request: NextRequest) {
  try {
    if (!origenValido(request)) return NextResponse.json({ error: "Origen inválido" }, { status: 403 });
    const dueno = await cuenta();
    if (!dueno) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
    if (await rateLimited(`cita-cliente:${dueno.email.toLowerCase()}`, 10, 60 * 60 * 1000)) {
      return NextResponse.json({ error: "Demasiados cambios seguidos. Espera un rato o escríbenos por WhatsApp." }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const { accion, fecha, hora } = body ?? {};
    const id = typeof body?.id === "string" ? body.id : "";
    const db = getDb();
    if (accion === "cancelar") {
      const r = await cancelarCita(db, id, dueno);
      return r.ok ? NextResponse.json({ ok: true }) : rechazo(r.motivo);
    }
    if (accion !== "cambiar" || !/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? "") || !/^\d{2}:\d{2}$/.test(hora ?? "")) {
      return NextResponse.json({ error: "Elige el día y la hora" }, { status: 400 });
    }
    const r = await cambiarHoraCita(db, id, dueno, fecha, hora);
    return r.ok ? NextResponse.json({ ok: true }) : rechazo(r.motivo);
  } catch (error) {
    console.error("Error en POST /api/cliente/mi-cuenta/cita", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
