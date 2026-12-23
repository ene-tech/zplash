// Sorteo de la web (zplash.cl/sorteo, ver src/lib/sorteo). Tres usos:
//
//   npx tsx --conditions=react-server --env-file=.env.local scripts/sorteo.mts
//     Medición (solo lectura): inscritos por día, fichas nuevas/actualizadas,
//     descuentos de primera vez emitidos y usados, y ventas de las fichas nuevas.
//
//   ... scripts/sorteo.mts --sortear
//     Simulacro del sorteo: muestra a quiénes elegiría. No escribe nada (y cada
//     corrida elige distinto: el resultado que vale es el de --confirmar).
//     Todo cliente con nombre, correo y celular buenos participa aunque no se
//     haya inscrito (bases, decisión del 18-dic-2026): antes de elegir se suman
//     al bolillero, uno por correo (la ficha con más visitas), con
//     ficha = 'automatico'. Con --confirmar quedan guardados con su número.
//
//   ... scripts/sorteo.mts --sortear --confirmar
//     El sorteo de verdad, una sola vez: elige SORTEO_GANADORES al azar
//     (crypto, sin intervención) entre los inscritos que no han ganado, marca
//     ganador_en y carga a cada patente SORTEO_LAVADOS_POR_GANADOR tickets
//     "vale" que solo esa patente puede canjear, válidos hasta
//     SORTEO_PREMIO_VALIDO_HASTA. Guarda la lista en scripts/sorteo-<id>-ganadores.json
//     para avisarles.
//
//   ... scripts/sorteo.mts --anular NUMERO [--confirmar]
//     Ganador que no respondió en 7 días (ver bases): vence al tiro sus
//     tickets sin usar (fecha_caducidad = ahora; anulado_en no existe en
//     producción) y, como sigue con ganador_en, queda fuera de los suplentes. Después,
//     el suplente: --sortear --cantidad 1 --confirmar.
import crypto from "node:crypto";
import { writeFileSync } from "node:fs";
import postgres from "postgres";
import { generarCodigoCupon } from "@/lib/helpers/cupones";
import { formatTelefono } from "@/lib/helpers/validadores";
import { datosFaltantesSorteo, limpiarNombre } from "@/lib/sorteo/datosCompletos";
import {
  SORTEO_CUPON_LOTE,
  SORTEO_DIAS_CANJE,
  SORTEO_GANADORES,
  SORTEO_ID,
  SORTEO_LAVADOS_POR_GANADOR,
  SORTEO_PREMIO_VALIDO_HASTA,
} from "@/lib/sorteo/config";

const LOTE_PREMIO = `Sorteo ${SORTEO_ID} - Premio`;
const args = process.argv.slice(2);
const sortear = args.includes("--sortear");
const confirmar = args.includes("--confirmar");
const iCantidad = args.indexOf("--cantidad");
const cantidad = iCantidad >= 0 ? Number(args[iCantidad + 1]) : SORTEO_GANADORES;

const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 1 });

type Participante = { id: string; numero: number; patente: string; nombre: string; email: string; telefono: string; cliente_id: string | null };

/** Fisher-Yates con crypto.randomInt: cada inscrito tiene la misma probabilidad. */
function elegir<T>(lista: T[], n: number): T[] {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

try {
  const iAnular = args.indexOf("--anular");
  if (iAnular >= 0) {
    const numero = Number(args[iAnular + 1]);
    const [p] = await sql<{ id: string; patente: string; ganador_en: Date | null }[]>`
      select id, patente, ganador_en from sorteo_participantes where sorteo = ${SORTEO_ID} and numero = ${numero}`;
    if (!p) throw new Error(`No hay participante N° ${args[iAnular + 1]} en ${SORTEO_ID}`);
    if (!p.ganador_en) throw new Error(`N° ${numero} (${p.patente}) no es ganador`);
    const tickets = await sql`
      select codigo, usado from cupones where id like ${`sorteo-${SORTEO_ID}-${p.id}-%`}`;
    console.table(tickets);
    if (tickets.some((t) => t.usado)) console.log("Ojo: algún ticket ya se usó; ese no se puede anular.");
    if (!confirmar) throw new Error("simulacro: no se anuló nada. Agregar --confirmar");
    const anulados = await sql`
      update cupones set fecha_caducidad = now()
      where id like ${`sorteo-${SORTEO_ID}-${p.id}-%`} and usado = false and fecha_caducidad > now() returning codigo`;
    console.log(`${anulados.length} ticket(s) de ${p.patente} anulados. Sortea el suplente con --sortear --cantidad 1 --confirmar`);
    process.exit(0);
  }

  if (!sortear) {
    const porDia = await sql`
      select (creado_en at time zone 'America/Santiago')::date dia, count(*)::int inscritos,
        count(*) filter (where ficha = 'nueva')::int nuevas,
        count(*) filter (where ficha = 'cliente')::int clientes,
        count(*) filter (where ficha = 'automatico')::int automaticos,
        count(*) filter (where ficha in ('dueno', 'actualizar', 'sin_cambios'))::int con_codigo
      from sorteo_participantes where sorteo = ${SORTEO_ID} group by 1 order by 1`;
    console.table(porDia);
    const [cupones] = await sql`
      select count(*)::int emitidos, count(*) filter (where usado)::int usados
      from cupones where nombre_lote = ${SORTEO_CUPON_LOTE}`;
    console.log("Descuentos de primera vez:", cupones);
    const [ventas] = await sql`
      select count(distinct p.cliente_id)::int compradores, coalesce(sum(coalesce(v.monto_cobrado, v.precio)), 0)::int monto
      from sorteo_participantes p join ventas v on v.cliente_id = p.cliente_id and v.fecha >= p.creado_en
      where p.sorteo = ${SORTEO_ID} and p.ficha = 'nueva'`;
    console.log("Fichas nuevas que ya compraron (ventas desde la inscripción):", ventas);
    // De dónde vino cada inscrito (columnas utm_* desde el 23-dic-2026; los
    // anteriores salen "sin marca"). Compras y monto solo de las fichas nuevas:
    // a un cliente que ya venía no se le puede atribuir la compra al sorteo.
    try {
      const porOrigen = await sql`
        select origen, campana, count(*)::int inscritos,
          count(*) filter (where ficha = 'nueva')::int nuevas,
          count(*) filter (where ficha = 'nueva' and v.n > 0)::int nuevas_compraron,
          coalesce(sum(v.monto) filter (where ficha = 'nueva'), 0)::int monto_nuevas
        from (
          select p.*,
            case when utm_source = 'meta' then 'Anuncio Meta'
                 when utm_source = 'instagram' then 'Instagram (Comenta LAVADO)'
                 when utm_source is not null then utm_source
                 when fbclid is not null then 'Meta/Instagram sin utm'
                 else 'Sin marca' end origen,
            coalesce(utm_campaign, '') campana
          from sorteo_participantes p
          where p.sorteo = ${SORTEO_ID} and p.ficha in ('nueva', 'cliente')
        ) p
        left join lateral (
          select count(*)::int n, coalesce(sum(coalesce(v.monto_cobrado, v.precio)), 0) monto
          from ventas v where v.cliente_id = p.cliente_id and v.fecha >= p.creado_en
        ) v on true
        group by 1, 2 order by 3 desc`;
      console.log("Por origen de la visita:");
      console.table(porOrigen);
    } catch (error) {
      console.log("Por origen: todavía no está el SQL supabase/sorteo-origen-2026-12-23.sql", (error as Error).message);
    }
    process.exit(0);
  }

  if (!Number.isInteger(cantidad) || cantidad < 1) throw new Error("--cantidad tiene que ser un entero positivo");

  // Clientes con los datos completos que no se inscribieron: participan igual.
  // Uno por correo y sin patentes ni correos que ya estén en el bolillero. Se
  // suman una sola vez, en el sorteo principal: el del suplente no agrega a
  // nadie (la foto de clientes es la del día del sorteo).
  const [{ yaSumados }] = await sql<{ yaSumados: number }[]>`
    select count(*)::int "yaSumados" from sorteo_participantes where sorteo = ${SORTEO_ID} and ficha = 'automatico'`;
  const fichas = yaSumados ? [] : await sql<{ id: string; patente: string; nombre: string; email: string; telefono: string }[]>`
    select c.id, c.patente, c.nombre, lower(trim(c.email)) email, c.telefono
    from clientes c
    where c.patente is not null and coalesce(c.non_grato, false) = false
      and not exists (select 1 from sorteo_participantes p where p.sorteo = ${SORTEO_ID}
        and (p.patente = c.patente or lower(p.email) = lower(trim(c.email))))
    order by coalesce(c.visitas, 0) desc, c.creado_en`;
  const vistos = new Set<string>();
  const automaticos = fichas.filter((f) => {
    if (datosFaltantesSorteo(f).length || vistos.has(f.email)) return false;
    vistos.add(f.email);
    return true;
  });
  console.log(`${automaticos.length} clientes con datos completos se suman automáticamente al bolillero.`);
  if (confirmar && automaticos.length) {
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext(${"sorteo:" + SORTEO_ID}))`;
      const [{ max }] = await tx<{ max: number }[]>`
        select coalesce(max(numero), 0)::int max from sorteo_participantes where sorteo = ${SORTEO_ID}`;
      const ahora = new Date();
      const filas = automaticos.map((f, i) => ({
        id: `auto-${SORTEO_ID}-${f.id}`,
        sorteo: SORTEO_ID,
        numero: max + i + 1,
        patente: f.patente,
        cliente_id: f.id,
        nombre: limpiarNombre(f.nombre),
        email: f.email,
        telefono: formatTelefono(f.telefono),
        ficha: "automatico",
        creado_en: ahora,
      }));
      for (let i = 0; i < filas.length; i += 500) await tx`insert into sorteo_participantes ${tx(filas.slice(i, i + 500))}`;
    });
  }
  // Sin non grato: no pueden recibir premios.
  const inscritos = await sql<Participante[]>`
    select p.id, p.numero, p.patente, p.nombre, p.email, p.telefono, p.cliente_id
    from sorteo_participantes p left join clientes c on c.id = p.cliente_id
    where p.sorteo = ${SORTEO_ID} and p.ganador_en is null and coalesce(c.non_grato, false) = false
    order by p.numero`;
  // En el simulacro los automáticos no están guardados: entran sin número.
  const candidatos: Participante[] = confirmar
    ? inscritos
    : [...inscritos, ...automaticos.map((f) => ({ id: "", numero: 0, patente: f.patente, nombre: f.nombre, email: f.email, telefono: f.telefono, cliente_id: f.id }))];
  console.log(`${candidatos.length} inscritos en el bolillero; se eligen ${cantidad}.`);
  const ganadores = elegir(candidatos, cantidad);
  console.table(ganadores.map((g) => ({ numero: g.numero, patente: g.patente, nombre: g.nombre, telefono: g.telefono, email: g.email })));
  if (!confirmar) throw new Error("simulacro: no se escribió nada. Agregar --confirmar para el sorteo de verdad");

  const usados = new Set((await sql<{ codigo: string }[]>`select codigo from cupones`).map((r) => r.codigo));
  const ahora = new Date();
  const salida: (Participante & { tickets: string[] })[] = [];
  await sql.begin(async (tx) => {
    for (const g of ganadores) {
      const [marcado] = await tx`update sorteo_participantes set ganador_en = ${ahora} where id = ${g.id} and ganador_en is null returning id`;
      if (!marcado) throw new Error(`${g.patente} ya estaba marcado como ganador: alguien corrió el sorteo en paralelo`);
      const tickets: string[] = [];
      for (let i = 0; i < SORTEO_LAVADOS_POR_GANADOR; i++) {
        const codigo = generarCodigoCupon(usados);
        usados.add(codigo);
        tickets.push(codigo);
        await tx`insert into cupones ${tx({
          id: `sorteo-${SORTEO_ID}-${g.id}-${i + 1}`,
          codigo,
          nombre_lote: LOTE_PREMIO,
          valor: 0,
          numero_lote: i + 1,
          total_lote: SORTEO_LAVADOS_POR_GANADOR,
          fecha_caducidad: new Date(SORTEO_PREMIO_VALIDO_HASTA),
          usado: false,
          creado_en: ahora,
          creado_por: "sorteo",
          tipo: "vale",
          patente_asignada: g.patente,
          // Intransferible: solo la patente ganadora lo canjea (ver bases).
          patentes_autorizadas: tx.json([g.patente]),
          // Solo de lunes a jueves (ver bases).
          dias_semana: tx.json(SORTEO_DIAS_CANJE),
          email: g.email,
        })}`;
      }
      salida.push({ ...g, tickets });
    }
  });
  const archivo = `scripts/sorteo-${SORTEO_ID}-ganadores-${ahora.toISOString().slice(0, 19).replace(/:/g, "")}.json`;
  writeFileSync(archivo, JSON.stringify({ sorteadoEn: ahora.toISOString(), ganadores: salida }, null, 2));
  console.log(`${salida.length} ganadores marcados y premios cargados (lote "${LOTE_PREMIO}"). Lista en ${archivo}`);
} finally {
  await sql.end();
}
