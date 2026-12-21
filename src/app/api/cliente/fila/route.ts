import { NextResponse } from "next/server";
import { and, inArray, like } from "drizzle-orm";
import { getDb } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { getConfig } from "@/lib/dataAccess/config";
import { leerFotosFila } from "@/lib/dataAccess/storage";
import { ahoraEnSantiago, dentroDeHorarioOperador, fotoFilaFresca } from "@/lib/helpers";
import { PREFIJO_FCM } from "@/lib/push/fcm";

export const runtime = "nodejs";

// Fotos de la fila para el cliente de la app (ver FilaEnVivo.tsx). Desde
// dic-2026 la ve cualquiera con cuenta, ya no solo el que tiene plan (pedido
// del dueño), con dos condiciones que se revisan acá: tener los avisos de la
// app activados y que el local esté abierto. La ubicación solo la sabe el
// teléfono: el permiso lo exige ActivarAvisosApp y los 20 km del local los
// revisa FilaEnVivo en el teléfono (no se manda acá, a propósito).
//
// Ojo: el registro de los avisos lo declara el propio teléfono y no se valida
// contra Firebase, así que en los hechos basta con tener cuenta. Las cámaras
// tienen que apuntar a algo que pueda ver cualquiera que pase por la calle.

// El horario del mesón cierra 15 min después del publicado, para alcanzar a
// registrar al último auto: a esa hora ya no hay fila que mostrar.
const MARGEN_CIERRE_MS = 15 * 60_000;

export async function GET() {
  const sesion = await leerSesionCliente();
  if (!sesion) {
    return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  }

  const [conAvisos] = await getDb()
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(and(inArray(pushSubscriptions.clienteId, sesion.clienteIds), like(pushSubscriptions.endpoint, `${PREFIJO_FCM}%`)))
    .limit(1);
  if (!conAvisos) {
    return NextResponse.json({ ok: false, error: "Avisos sin activar" }, { status: 403 });
  }

  // Lista vacía (y no un error) = tiene permiso, pero el local está cerrado o
  // ninguna cámara tiene foto de recién (el celular del local apagado o sin red).
  const config = await getConfig();
  const ahora = ahoraEnSantiago();
  const abierto = dentroDeHorarioOperador(config, ahora) && dentroDeHorarioOperador(config, new Date(ahora.getTime() + MARGEN_CIERRE_MS));
  const fotos = abierto ? (await leerFotosFila()).filter((f) => fotoFilaFresca(f.capturadoEn)) : [];
  return NextResponse.json({ ok: true, fotos: fotos.map(({ camara, url }) => ({ camara, url })) });
}
