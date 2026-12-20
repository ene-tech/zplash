import "server-only";

import { and, eq, gte, like, lt, ne, or, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { bloqueosAgenda, citaServicios, citas, clientes, config, horariosAgenda, precios, preciosTamano, servicios } from "@/db/schema";
import { notaReservaWeb } from "@/lib/agenda";
import {
  ADICIONALES_AGENDA_WEB,
  DIAS_AGENDA_WEB,
  diasAgendaWeb,
  horasLibresDelDia,
  isoDesdeSantiago,
  jornadaDelDia,
  MAX_RESERVAS_WEB_POR_DIA,
  MAX_RESERVAS_WEB_POR_PATENTE,
  PASO_AGENDA_WEB_MIN,
  PREFIJO_CITA_SIN_PAGO,
  sumarDiasYMD,
} from "@/lib/agendaWeb";
import { duracionCita, uid } from "@/lib/helpers";
import { TAMANOS_VEHICULO, type TamanoVehiculo } from "@/types";

export const esTamano = (t: unknown): t is TamanoVehiculo => TAMANOS_VEHICULO.includes(t as TamanoVehiculo);

/** Servicio activo con su precio y duración para el tamaño elegido. El precio
 * por tamaño cae al precio plano si esa talla no está cargada (mismo criterio
 * que precioServicioTamano). null = no se vende. */
export async function servicioParaAgendar(db: DbOrTx, servicioId: string, tamano: TamanoVehiculo) {
  const [s] = await db.select().from(servicios).where(eq(servicios.id, servicioId)).limit(1);
  if (!s || !s.activo) return null;
  const [plano] = await db.select({ normal: precios.normal }).from(precios).where(eq(precios.plan, s.id)).limit(1);
  const [porTamano] = await db.select().from(preciosTamano).where(eq(preciosTamano.servicioId, s.id)).limit(1);
  const precio = Number(porTamano?.[tamano] || 0) || Number(plano?.normal || 0);
  const duracion = s.duracionTamano?.[tamano] || s.duracionMinutos;
  if (precio <= 0 || duracion <= 0) return null;
  // Sin precios por tamaño el cliente no elige tamaño (la página manda "m").
  return { id: s.id, nombre: s.nombre, precio, duracion, eligeTamano: !!porTamano };
}

/** El servicio más los adicionales elegidos, como una sola cita: precio sumado
 * y duración con la misma regla del mesón (duracionCita), redondeada hacia
 * arriba al paso de la agenda. `adicionalId` trae los ids separados por coma
 * (null/"" = sin adicionales). null = algo no se vende, o no va junto. */
export async function conjuntoParaAgendar(db: DbOrTx, servicioId: string, tamano: TamanoVehiculo, adicionalId?: string | null) {
  const servicio = await servicioParaAgendar(db, servicioId, tamano);
  if (!servicio) return null;
  const pedidos = new Set(adicionalId?.split(",").filter(Boolean));
  if (!pedidos.size) return { ...servicio, servicioIds: [servicio.id] };
  const ids = (ADICIONALES_AGENDA_WEB[servicio.id] ?? []).filter((id) => pedidos.has(id));
  if (ids.length !== pedidos.size) return null;
  const conjunto = [servicio];
  for (const id of ids) {
    const adicional = await servicioParaAgendar(db, id, tamano);
    if (!adicional) return null;
    conjunto.push(adicional);
  }
  const [cfg] = await db
    .select({ agendaDescuentoCombinadoPct: config.agendaDescuentoCombinadoPct, agendaTopeMinutos: config.agendaTopeMinutos })
    .from(config)
    .limit(1);
  const minutos = duracionCita(conjunto.map((s) => s.duracion), cfg ?? { agendaDescuentoCombinadoPct: 0, agendaTopeMinutos: 0 });
  return {
    ...servicio,
    nombre: conjunto.map((s) => s.nombre).join(" + "),
    precio: conjunto.reduce((a, s) => a + s.precio, 0),
    // Nunca menos que el servicio solo: el % y el tope del mesón podrían achicarlo.
    duracion: Math.ceil(Math.max(servicio.duracion, minutos) / PASO_AGENDA_WEB_MIN) * PASO_AGENDA_WEB_MIN,
    servicioIds: conjunto.map((s) => s.id),
  };
}

/** Horario, bloqueos y citas entre dos días (Chile), ambos incluidos. `salvo`:
 * la cita que se está moviendo, que no se estorba a sí misma. */
async function agendaEntre(db: DbOrTx, desde: string, hasta: string, salvo?: string) {
  const [horarios, bloqueos, citasRango] = await Promise.all([
    db.select().from(horariosAgenda),
    db.select().from(bloqueosAgenda).where(and(gte(bloqueosAgenda.fecha, desde), lt(bloqueosAgenda.fecha, sumarDiasYMD(hasta, 1)))),
    db
      .select({
        id: citas.id,
        fechaHora: citas.fechaHora,
        duracionMinutos: citas.duracionMinutos,
        estado: citas.estado,
        creadoEn: citas.creadoEn,
      })
      .from(citas)
      .where(
        and(
          gte(citas.fechaHora, isoDesdeSantiago(desde, "00:00")),
          lt(citas.fechaHora, isoDesdeSantiago(sumarDiasYMD(hasta, 1), "00:00")),
          ne(citas.estado, "cancelada"),
          salvo ? ne(citas.id, salvo) : undefined
        )
      ),
  ]);
  return {
    horarios,
    bloqueos: bloqueos.map((b) => ({ ...b, horaInicio: b.horaInicio ?? undefined, horaFin: b.horaFin ?? undefined })),
    citas: citasRango,
  };
}

/** Días con al menos una hora libre para esta duración, de hoy a
 * DIAS_AGENDA_WEB, con la jornada de cada uno para dibujarla. */
export async function disponibilidadWeb(db: DbOrTx, duracion: number, ahora = new Date(), salvo?: string) {
  const dias = diasAgendaWeb(ahora);
  const agenda = await agendaEntre(db, dias[0], dias[DIAS_AGENDA_WEB - 1], salvo);
  return dias
    .map((fecha) => ({
      fecha,
      horas: horasLibresDelDia(fecha, duracion, agenda.horarios, agenda.bloqueos, agenda.citas, ahora),
      jornada: jornadaDelDia(fecha, agenda.horarios, agenda.bloqueos, agenda.citas, ahora),
    }))
    .filter((d) => d.horas.length > 0);
}

/** ¿Sigue libre esa hora? Se llama con el candado de agenda tomado (ver
 * webpay/crear), justo antes de reservarla. */
export async function horaSigueLibre(db: DbOrTx, fecha: string, hora: string, duracion: number, ahora = new Date(), salvo?: string) {
  if (!diasAgendaWeb(ahora).includes(fecha)) return false;
  const agenda = await agendaEntre(db, fecha, fecha, salvo);
  return horasLibresDelDia(fecha, duracion, agenda.horarios, agenda.bloqueos, agenda.citas, ahora).includes(hora);
}

export type ResultadoReservaSinPago =
  | { ok: true; citaId: string; fechaHora: string; clienteId: string | null }
  | { ok: false; motivo: "ocupada" | "tope" | "tope_diario" };

/**
 * Reserva sin pago (decisión del usuario, 18-dic-2026): la cita queda
 * "agendado" de inmediato, con origen "publico", y el servicio se cobra en el
 * local como cualquier cita del mesón. Mismo candado que la reserva con pago
 * (webpay/crear) para que dos personas no tomen la misma hora.
 */
/** Por qué no se podría agendar ahora, o null si se puede. Lo usa la reserva
 * bajo su candado y, sin candado, la ruta antes de mandar el código por SMS:
 * así no se gasta un SMS en una reserva que igual va a rebotar. */
export async function motivoNoReservable(
  db: DbOrTx,
  r: { fecha: string; hora: string; duracion: number; patente: string; telefono: string },
  ahora = new Date()
): Promise<"tope" | "tope_diario" | "ocupada" | null> {
  // Tope por patente y por celular: con un mismo celular no se toma toda la
  // agenda cambiando de patente.
  const futuras = await db
    .select({ patente: citas.patente, telefono: citas.telefono })
    .from(citas)
    .where(
      and(
        or(eq(citas.patente, r.patente), eq(citas.telefono, r.telefono)),
        eq(citas.origen, "publico"),
        eq(citas.estado, "agendado"),
        gte(citas.fechaHora, ahora.toISOString())
      )
    );
  if (
    futuras.filter((c) => c.patente === r.patente).length >= MAX_RESERVAS_WEB_POR_PATENTE ||
    futuras.filter((c) => c.telefono === r.telefono).length >= MAX_RESERVAS_WEB_POR_PATENTE
  ) {
    return "tope";
  }
  // Tope global del día: si alguien rota patentes, celulares e IPs, no llena
  // la agenda ni gasta el saldo de SMS más allá de esto.
  const [{ hoy }] = await db
    .select({ hoy: sql<number>`count(*)::int` })
    .from(citas)
    .where(and(like(citas.id, `${PREFIJO_CITA_SIN_PAGO}%`), sql`${citas.creadoEn} > now() - interval '24 hours'`));
  if (hoy >= MAX_RESERVAS_WEB_POR_DIA) return "tope_diario";
  if (!(await horaSigueLibre(db, r.fecha, r.hora, r.duracion, ahora))) return "ocupada";
  return null;
}

export async function reservarSinPago(
  db: DbOrTx,
  r: {
    servicioIds: string[];
    tamano: TamanoVehiculo | null;
    /** Marca y modelo elegidos, para que el mesón lo vea en las notas. */
    auto?: string | null;
    fecha: string;
    hora: string;
    duracion: number;
    patente: string;
    nombre: string;
    telefono: string;
  },
  ahora = new Date()
): Promise<ResultadoReservaSinPago> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('agenda_web'))`);
    const motivo = await motivoNoReservable(tx, r, ahora);
    if (motivo) return { ok: false, motivo } as const;

    const [ficha] = await tx.select({ id: clientes.id }).from(clientes).where(eq(clientes.patente, r.patente)).limit(1);
    const citaId = `${PREFIJO_CITA_SIN_PAGO}${uid()}`;
    const fechaHora = isoDesdeSantiago(r.fecha, r.hora);
    await tx.insert(citas).values({
      id: citaId,
      clienteId: ficha?.id ?? null,
      patente: r.patente,
      nombre: r.nombre,
      telefono: r.telefono,
      fechaHora,
      duracionMinutos: r.duracion,
      estado: "agendado",
      notas: notaReservaWeb(r.auto, r.tamano),
      origen: "publico",
      creadoPor: "Web",
    });
    await tx.insert(citaServicios).values(r.servicioIds.map((servicioId) => ({ id: `${citaId}:${servicioId}`, citaId, servicioId })));
    return { ok: true, citaId, fechaHora, clienteId: ficha?.id ?? null } as const;
  });
}

/** ¿Es una reserva web real de las últimas 24 h? Para el evento Schedule de
 * Meta (/api/meta/evento), que es público. */
export async function citaWebReciente(db: DbOrTx, citaId: string): Promise<boolean> {
  if (!citaId.startsWith(PREFIJO_CITA_SIN_PAGO)) return false;
  const [fila] = await db
    .select({ id: citas.id })
    .from(citas)
    .where(and(eq(citas.id, citaId), eq(citas.origen, "publico"), sql`${citas.creadoEn} > now() - interval '24 hours'`))
    .limit(1);
  return !!fila;
}
