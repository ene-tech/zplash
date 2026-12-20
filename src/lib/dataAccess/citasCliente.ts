import "server-only";

import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { citas } from "@/db/schema";
import { diaYHoraDeCita, isoDesdeSantiago } from "@/lib/agendaWeb";
import { formatTelefono } from "@/lib/helpers";
import { citaPagadaOnline, citaYaCobrada } from "@/lib/pagos/pagoCitaAgendada";
import { horaSigueLibre } from "./agendaWeb";

// El cliente cambia o cancela su hora desde la app (pedido del dueño,
// 20-dic-2026). Solo las que siguen "agendado" y no han empezado: con el auto
// en el local la maneja el mesón.

export interface DuenoCita {
  clienteIds: string[];
  patentes: string[];
  /** Celulares de las fichas de la cuenta. */
  telefonos: (string | null | undefined)[];
}
type CitaRow = typeof citas.$inferSelect;
export type MotivoCita = "no_existe" | "ya_no" | "ocupada" | "pagada" | "otro_celular";

/** La cita si es de esta cuenta (mismo criterio con que se muestra, ver
 * /api/cliente/mi-cuenta) y todavía se puede mover. */
export async function citaGestionable(
  db: DbOrTx,
  citaId: string,
  { clienteIds, patentes, telefonos }: DuenoCita,
  ahora = new Date(),
  bloquear = false
): Promise<{ ok: true; cita: CitaRow } | { ok: false; motivo: MotivoCita }> {
  const consulta = db
    .select()
    .from(citas)
    .where(and(eq(citas.id, citaId), or(inArray(citas.patente, patentes), inArray(citas.clienteId, clienteIds))))
    .limit(1);
  const [cita] = await (bloquear ? consulta.for("update") : consulta);
  if (!cita) return { ok: false, motivo: "no_existe" };
  if (cita.estado !== "agendado" || new Date(cita.fechaHora) <= ahora) return { ok: false, motivo: "ya_no" };
  // Cualquiera puede sumar a su cuenta una patente sin ficha (ver
  // vincularPatenteACuenta), así que la patente sola no prueba que la hora sea
  // suya: el celular de la cuenta tiene que ser el que agendó, la misma regla
  // con que reserva sin código (ver confirmadoPorCuenta en agenda/reservar).
  const celular = formatTelefono(cita.telefono);
  if (!celular || !telefonos.some((t) => formatTelefono(t) === celular)) return { ok: false, motivo: "otro_celular" };
  return { ok: true, cita };
}

/** Al final de las notas: el comienzo lo lee el mesón (ver autoYTamanoDeNota). */
const conNota = (notas: string | null, extra: string) => [notas, extra].filter(Boolean).join(" · ");

/** Mismo candado que al reservar, para que dos personas no tomen la misma hora. */
export async function cambiarHoraCita(db: DbOrTx, citaId: string, dueno: DuenoCita, fecha: string, hora: string, ahora = new Date()) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('agenda_web'))`);
    const r = await citaGestionable(tx, citaId, dueno, ahora, true);
    if (!r.ok) return r;
    if (!(await horaSigueLibre(tx, fecha, hora, r.cita.duracionMinutos, ahora, citaId))) return { ok: false, motivo: "ocupada" } as const;
    const antes = diaYHoraDeCita(r.cita.fechaHora);
    const fechaHora = isoDesdeSantiago(fecha, hora);
    await tx
      .update(citas)
      .set({ fechaHora, notas: conNota(r.cita.notas, `el cliente la cambió en la app, antes ${antes.dia} ${antes.hora}`) })
      .where(eq(citas.id, citaId));
    return { ok: true, fechaHora } as const;
  });
}

/** Una hora ya cobrada no se cancela sola: hay plata que devolver. */
export async function cancelarCita(db: DbOrTx, citaId: string, dueno: DuenoCita, ahora = new Date()) {
  const previa = await citaGestionable(db, citaId, dueno, ahora);
  if (!previa.ok) return previa;
  if ((await citaYaCobrada(citaId)) || (await citaPagadaOnline(db, citaId))) return { ok: false, motivo: "pagada" } as const;
  return db.transaction(async (tx) => {
    const r = await citaGestionable(tx, citaId, dueno, ahora, true);
    if (!r.ok) return r;
    await tx.update(citas).set({ estado: "cancelada", notas: conNota(r.cita.notas, "cancelada por el cliente en la app") }).where(eq(citas.id, citaId));
    return { ok: true } as const;
  });
}
