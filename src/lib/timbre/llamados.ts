import "server-only";
import { and, asc, desc, eq, gte, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { ingresos, llamadosTimbre } from "@/db/schema";
import { uid } from "@/lib/helpers";
import { enviarPushAStaff } from "@/lib/push/enviar";
import { nombreZonaTimbre } from "./zonas";

export type LlamadoTimbre = {
  id: string;
  zona: string;
  patente: string | null;
  mensaje: string | null;
  creadoEn: string;
};

// Si la misma patente aprieta de nuevo en la misma zona antes de esto, no
// suena un segundo timbre. Otra patente en la misma zona es otro cliente:
// llamado aparte.
const VENTANA_REPETIDO_MS = 3 * 60 * 1000;

/** Graba el llamado y devuelve el aviso push a mandar, o null si era un toque repetido. */
export async function crearLlamadoTimbre(datos: {
  zona: string;
  patente: string;
  mensaje: string | null;
}): Promise<(() => Promise<void>) | null> {
  const db = getDb();
  const desde = new Date(Date.now() - VENTANA_REPETIDO_MS).toISOString();
  const abiertos = await db
    .select({ id: llamadosTimbre.id, patente: llamadosTimbre.patente, mensaje: llamadosTimbre.mensaje })
    .from(llamadosTimbre)
    .where(and(eq(llamadosTimbre.zona, datos.zona), isNull(llamadosTimbre.atendidoEn), gte(llamadosTimbre.creadoEn, desde)))
    .orderBy(desc(llamadosTimbre.creadoEn));
  const repetido = abiertos.find((a) => a.patente === datos.patente);

  if (repetido) {
    // Solo completa lo que faltaba; nunca pisa lo que ya escribió.
    if (!repetido.mensaje && datos.mensaje) {
      await db.update(llamadosTimbre).set({ mensaje: datos.mensaje }).where(eq(llamadosTimbre.id, repetido.id));
    }
    return null;
  }

  await db.insert(llamadosTimbre).values({ id: uid(), ...datos });

  const zona = nombreZonaTimbre(datos.zona) ?? datos.zona;
  const detalle = [datos.patente, datos.mensaje].filter(Boolean).join(" · ");
  return async () => {
    try {
      await enviarPushAStaff({
        title: `🔔 Cliente llamando en ${zona}`,
        body: detalle || "Un cliente necesita ayuda.",
        url: "/admin",
      });
    } catch (error) {
      // El push es un extra: el panel igual suena con el llamado ya grabado.
      console.error("Error mandando push del timbre", error);
    }
  };
}

// Solo puede llamar quien pasó por el mesón hace poco: sin esto, cualquiera
// con el link (o una foto del QR) podría hacer sonar el local desde su casa.
const VENTANA_INGRESO_MS = 60 * 60 * 1000;

export async function pasoPorElMesonReciente(patente: string): Promise<boolean> {
  const desde = new Date(Date.now() - VENTANA_INGRESO_MS).toISOString();
  const [fila] = await getDb()
    .select({ id: ingresos.id })
    .from(ingresos)
    .where(and(eq(ingresos.patente, patente), gte(ingresos.fecha, desde)))
    .limit(1);
  return !!fila;
}

// Postgres devuelve "2026-12-10 15:04:05.123+00", que Safari no sabe leer.
function aIso(fecha: string): string {
  return new Date(fecha.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString();
}

export async function listarLlamadosPendientes(): Promise<LlamadoTimbre[]> {
  const filas = await getDb()
    .select({
      id: llamadosTimbre.id,
      zona: llamadosTimbre.zona,
      patente: llamadosTimbre.patente,
      mensaje: llamadosTimbre.mensaje,
      creadoEn: llamadosTimbre.creadoEn,
    })
    .from(llamadosTimbre)
    .where(isNull(llamadosTimbre.atendidoEn))
    .orderBy(asc(llamadosTimbre.creadoEn))
    .limit(20);
  return filas.map((f) => ({ ...f, creadoEn: aIso(f.creadoEn) }));
}

export async function marcarLlamadoAtendido(id: string, atendidoPor: string): Promise<void> {
  await getDb()
    .update(llamadosTimbre)
    .set({ atendidoEn: new Date().toISOString(), atendidoPor })
    .where(and(eq(llamadosTimbre.id, id), isNull(llamadosTimbre.atendidoEn)));
}
