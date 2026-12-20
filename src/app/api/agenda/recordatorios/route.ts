import { NextRequest, NextResponse } from "next/server";
import { and, eq, gt, gte, inArray, isNotNull, lt, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { citaServicios, citas, mensajesSms, servicios } from "@/db/schema";
import { campanaRecordatorioCita, enSantiago, isoDesdeSantiago, sumarDiasYMD, textoSmsRecordatorioCita } from "@/lib/agendaWeb";
import { rechazoSiNoEsCron } from "@/lib/cron";
import { enviarSms } from "@/lib/sms/enviar";

export const runtime = "nodejs";

/** Una cita agendada hace menos que esto acaba de recibir la confirmación:
 * no se le manda además el recordatorio. */
const SIN_RECORDATORIO_SI_AGENDO_HACE_MIN = 3 * 60;
/** Un recordatorio más viejo que esto era para otro día: el cliente cambió su
 * hora después de recibirlo (ver /api/cliente/mi-cuenta/cita). */
const RECORDATORIO_VALE_HORAS = 20;

// Disparado por el cron de Vercel (vercel.json) una vez al día en la tarde.
// SMS de recordatorio a cada cita agendada desde la web para mañana (decisión
// del usuario, 18-dic-2026: la reserva es gratis y así baja el no-show). Uno
// por cita: la campaña lleva el id, y si ya hay un SMS con ella no se repite.
export async function GET(request: NextRequest) {
  const rechazo = rechazoSiNoEsCron(request);
  if (rechazo) return rechazo;

  const db = getDb();
  const ahora = new Date();
  const manana = sumarDiasYMD(enSantiago(ahora).fecha, 1);
  const filas = await db
    .select({ id: citas.id, nombre: citas.nombre, telefono: citas.telefono, fechaHora: citas.fechaHora, clienteId: citas.clienteId })
    .from(citas)
    .where(
      and(
        eq(citas.origen, "publico"),
        eq(citas.estado, "agendado"),
        isNotNull(citas.telefono),
        gte(citas.fechaHora, isoDesdeSantiago(manana, "00:00")),
        lt(citas.fechaHora, isoDesdeSantiago(sumarDiasYMD(manana, 1), "00:00")),
        lte(citas.creadoEn, new Date(ahora.getTime() - SIN_RECORDATORIO_SI_AGENDO_HACE_MIN * 60_000).toISOString())
      )
    );
  if (filas.length === 0) return NextResponse.json({ enviados: 0 });

  const ids = filas.map((c) => c.id);
  const [nombres, yaEnviados] = await Promise.all([
    db
      .select({ citaId: citaServicios.citaId, nombre: servicios.nombre })
      .from(citaServicios)
      .innerJoin(servicios, eq(servicios.id, citaServicios.servicioId))
      .where(inArray(citaServicios.citaId, ids)),
    db
      .select({ campana: mensajesSms.campana })
      .from(mensajesSms)
      .where(
        and(
          inArray(mensajesSms.campana, ids.map(campanaRecordatorioCita)),
          eq(mensajesSms.estado, "enviado"),
          gt(mensajesSms.creadoEn, new Date(ahora.getTime() - RECORDATORIO_VALE_HORAS * 60 * 60_000).toISOString())
        )
      ),
  ]);
  const enviados = new Set(yaEnviados.map((m) => m.campana));
  const servicioDe = new Map<string, string[]>();
  for (const n of nombres) servicioDe.set(n.citaId, [...(servicioDe.get(n.citaId) ?? []), n.nombre]);

  let ok = 0;
  const errores: string[] = [];
  for (const c of filas) {
    const campana = campanaRecordatorioCita(c.id);
    if (enviados.has(campana) || !c.telefono) continue;
    const r = await enviarSms({
      telefono: c.telefono,
      texto: textoSmsRecordatorioCita({ nombre: c.nombre, servicio: (servicioDe.get(c.id) ?? ["tu servicio"]).join(" + "), fechaHora: c.fechaHora }),
      campana,
      clienteId: c.clienteId ?? undefined,
      enviadoPor: "cron",
    });
    if (r.ok) ok++;
    else errores.push(`${c.id}: ${r.error}`);
  }
  if (errores.length) console.error("Recordatorios de cita que no salieron", errores);
  return NextResponse.json({ enviados: ok, fallidos: errores.length });
}
