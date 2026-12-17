// Campaña "Esta Navidad regala un descuento" (dic-2026), por SMS y correo: a
// todos los clientes contactables, TRES códigos de $3.000 de descuento para
// que se los regalen a amigos y traerlos como clientes nuevos.
//
// Decisiones del usuario (17-dic-2026):
//  - Cada código rebaja $3.000 del Lavado Full Túnel en el mesón: es donde hoy
//    se acepta un código tipeado (ver cuponDescuentoMeson / operadorNotFound).
//    Plan, packs, aspirado y solo túnel no lo toman (el lote no está en
//    LOTES_SOLO_TUNEL), y la web no pide códigos.
//  - Abiertos a cualquier patente (sin soloClientesNuevos ni patente_asignada).
//    Cada código es de un solo uso global, mismo esquema que los "-amigo" de
//    campana-lluvia-5999-oct-2026: un único código con un_uso_por_patente no
//    tendría tope y podría circular sin límite.
//  - No acumulables: el mesón aplica un solo código por cobro, así que dos
//    códigos no se suman en el mismo lavado.
//  - Vencen 10 días después del envío, a las 23:59 de Chile. La fecha se fija
//    al primer --enviar y queda en el JSON, para que un reintento no la mueva.
//
// Fuera: sin_comunicacion_auto y fichas SIN-PATENTE. Un celular = un SMS y un
// email = un correo, con el cliente que vino más recientemente; un cliente
// puede recibir los dos, con los MISMOS códigos.
//
// Reanudable: la lista, los códigos y la fecha se congelan en el JSON y en la
// base al primer --enviar; el SMS no repite a quien ya lo recibió (campaña) y
// el correo no repite (disparo con origenId fijo por cliente).
//
// Uso:
//   npx tsx --conditions=react-server --env-file=.env.local scripts/campana-navidad-regala-3000-dic-2026.mts
//     Simulacro: conteos, textos y largo; no escribe ni envía nada.
//   npx tsx --conditions=react-server --env-file=.env.local scripts/campana-navidad-regala-3000-dic-2026.mts --enviar
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { getClientesByIds } from "@/lib/dataAccess/clientes";
import { eliminarDisparoReglaCorreo, obtenerOCrearReglaEnvioManual, registrarDisparoReglaCorreo } from "@/lib/dataAccess/mail";
import { clienteIdsConSmsDeCampana } from "@/lib/dataAccess/sms";
import { finDelDiaSantiago } from "@/lib/helpers";
import { ejecutarAccionReglaCorreo } from "@/lib/mailing/reglas/motor";
import { enviarSms } from "@/lib/sms/enviar";
import { normalizarSms, segmentosSms } from "@/lib/sms/texto";
import { construirVariables, generarCodigosCuponUnicos } from "@/lib/whatsapp/reglas/motor";

const CAMPANA = "navidad-regala-3000-dic-2026";
const ARCHIVO = `scripts/campana-${CAMPANA}.json`;
const LOTE = `Campaña ${CAMPANA}`;
const DESCUENTO = 3000;
const CODIGOS_POR_CLIENTE = 3;
const DIAS_VIGENCIA = 10;
const TEXTO_SMS =
  "Zplash: Esta Navidad regala un descuento! Aqui tienes 3 codigos de $3.000 para el lavado cualquier auto: {{c1}} {{c2}} {{c3}}. Hasta el {{hasta}}. No acumulables.";
const PLANTILLA_CORREO = {
  id: `correo-campana-${CAMPANA}`,
  nombre: "Campaña Navidad: regala un descuento (dic-2026)",
  asunto: "{{nombre}}, esta Navidad regala un descuento 🎄",
  cuerpo:
    "Hola {{nombre}},\n\nEsta Navidad te damos algo para regalar: **3 códigos de $3.000 de descuento** en el Lavado Full Túnel para tus amigos, familia o quien tú quieras.\n\n**{{codigo1}}**\n\n**{{codigo2}}**\n\n**{{codigo3}}**\n\nCada código sirve para **un lavado**, en cualquier vehículo. Solo hay que decirlo en caja al llegar al local. No son acumulables: un código por lavado.\n\nVálidos hasta el **{{hasta}}** (incluido).\n\n¡Felices fiestas y nos vemos en el túnel!",
};

type Fila = { id: string; codigos: string[]; sms: boolean; correo: boolean };

/** dd/mm del último día válido, en hora de Chile. */
const ddmm = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit" }).format(new Date(iso)).replace("-", "/");
const textoSms = (codigos: string[], hasta: string) =>
  TEXTO_SMS.replace("{{c1}}", codigos[0]).replace("{{c2}}", codigos[1]).replace("{{c3}}", codigos[2]).replace("{{hasta}}", hasta);

const enviar = process.argv.includes("--enviar");
const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 1 });
try {
  let filas: Fila[];
  let caduca: string;
  if (existsSync(ARCHIVO)) {
    ({ filas, caduca } = JSON.parse(readFileSync(ARCHIVO, "utf8")));
    console.log(`Usando la lista guardada en ${ARCHIVO}`);
  } else {
    caduca = finDelDiaSantiago(new Date(Date.now() + DIAS_VIGENCIA * 86_400_000));
    const crudas = await sql<{ id: string; tel: string; email: string }[]>`
      with ult as (
        select coalesce(i.cliente_id, c3.id) cid, max(i.fecha) f from ingresos i
        left join clientes c3 on i.cliente_id is null and upper(c3.patente) = upper(i.patente)
        group by 1
      )
      select c.id,
        regexp_replace(coalesce(c.telefono, ''), '[^0-9]', '', 'g') tel,
        lower(trim(coalesce(c.email, ''))) email
      from clientes c left join ult u on u.cid = c.id
      where not coalesce(c.sin_comunicacion_auto, false) and c.patente !~ '^SIN-PATENTE'
      order by greatest(u.f, c.ultima_visita) desc nulls last`;
    const telVisto = new Set<string>();
    const emailVisto = new Set<string>();
    const elegidas = crudas.flatMap(({ id, tel, email }) => {
      const sms = /^569\d{8}$/.test(tel) && !telVisto.has(tel);
      const correo = email.includes("@") && !emailVisto.has(email);
      if (sms) telVisto.add(tel);
      if (correo) emailVisto.add(email);
      return sms || correo ? [{ id, sms, correo }] : [];
    });
    // En el simulacro los códigos son de muestra: se generan de verdad (únicos
    // contra la base) recién al enviar.
    const n = CODIGOS_POR_CLIENTE;
    const codigos = enviar ? await generarCodigosCuponUnicos(elegidas.length * n) : elegidas.flatMap(() => ["AAAAAA", "BBBBBB", "CCCCCC"]);
    filas = elegidas.map((f, i) => ({ ...f, codigos: codigos.slice(n * i, n * i + n) }));
  }
  const hasta = ddmm(caduca);

  console.log({
    clientes: filas.length,
    codigos: filas.length * CODIGOS_POR_CLIENTE,
    sms: filas.filter((f) => f.sms).length,
    correo: filas.filter((f) => f.correo).length,
    caduca,
  });
  const ejemplo = normalizarSms(textoSms(["ABC123", "DEF456", "GHI789"], hasta));
  console.log(`SMS (${ejemplo.length} car., ${segmentosSms(ejemplo)} SMS): ${ejemplo}`);
  console.log(`Correo: ${PLANTILLA_CORREO.asunto}\n${PLANTILLA_CORREO.cuerpo}`);
  if (segmentosSms(ejemplo) > 1) throw new Error("El texto pasa de 1 SMS, acortarlo antes de enviar.");
  if (!enviar) throw new Error("simulacro: no se escribió ni envió nada. Agregar --enviar");

  if (!existsSync(ARCHIVO)) writeFileSync(ARCHIVO, JSON.stringify({ enviadoEn: new Date().toISOString(), caduca, filas }, null, 2));

  // 1. Códigos (antes de cualquier mensaje: el mensaje los promete). Abiertos,
  // un solo uso global cada uno, canal mesón. Id fijo por cliente y posición:
  // un reintento no emite otros.
  const ahora = new Date();
  const cupones = filas.flatMap((f) => f.codigos.map((codigo, i) => ({ id: `${CAMPANA}-${f.id}-${i + 1}`, codigo })));
  for (let i = 0; i < cupones.length; i += 200) {
    await sql`insert into cupones ${sql(
      cupones.slice(i, i + 200).map((c) => ({
        id: c.id,
        codigo: c.codigo,
        nombre_lote: LOTE,
        valor: DESCUENTO,
        numero_lote: 1,
        total_lote: 1,
        fecha_caducidad: new Date(caduca),
        usado: false,
        creado_en: ahora,
        creado_por: `campana-${CAMPANA}`,
        tipo: "descuento",
        es_porcentaje: false,
        canal: "local",
      }))
    )} on conflict (id) do nothing`;
  }
  const [{ n }] = await sql`select count(*)::int n from cupones where nombre_lote = ${LOTE}`;
  if (n < cupones.length) throw new Error(`Solo hay ${n} de ${cupones.length} códigos en la base: no se envía nada`);
  console.log(`${n} códigos en el lote "${LOTE}"`);

  // 2. SMS.
  const clientes = new Map((await getClientesByIds(filas.map((f) => f.id))).map((c) => [c.id, c]));
  const filasSms = filas.filter((f) => f.sms);
  const yaSms = new Set(await clienteIdsConSmsDeCampana(CAMPANA, filasSms.map((f) => f.id)));
  const rSms = { enviados: 0, fallidos: 0, repetidos: 0, primerError: undefined as string | undefined };
  for (const f of filasSms) {
    const c = clientes.get(f.id);
    if (!c?.telefono || c.sinComunicacionAuto) continue;
    if (yaSms.has(f.id)) {
      rSms.repetidos++;
      continue;
    }
    const r = await enviarSms({
      telefono: c.telefono,
      texto: textoSms(f.codigos, hasta),
      campana: CAMPANA,
      clienteId: f.id,
      enviadoPor: `campana-${CAMPANA}`,
    }).catch((e) => ({ ok: false, error: String(e) }));
    if (r.ok) rSms.enviados++;
    else {
      rSms.fallidos++;
      rSms.primerError ??= r.error;
    }
  }
  console.log("sms", rSms);

  // 3. Correo.
  await sql`insert into plantillas_correo (id, nombre, categoria, asunto, cuerpo, activo)
    values (${PLANTILLA_CORREO.id}, ${PLANTILLA_CORREO.nombre}, 'Campañas', ${PLANTILLA_CORREO.asunto}, ${PLANTILLA_CORREO.cuerpo}, true)
    on conflict (id) do nothing`;
  const regla = await obtenerOCrearReglaEnvioManual(PLANTILLA_CORREO.id, `campana-${CAMPANA}`);
  if (!regla) throw new Error("No se pudo crear la regla percha del correo");
  const rCorreo = { enviados: 0, fallidos: 0, omitidos: 0 };
  for (const f of filas.filter((f) => f.correo)) {
    const c = clientes.get(f.id);
    if (!c?.email) continue;
    const disparo = await registrarDisparoReglaCorreo({
      id: randomUUID(),
      reglaId: regla.id,
      origenTipo: "cliente",
      origenId: `${f.id}:${CAMPANA}`,
      clienteId: f.id,
      patente: c.patente,
      estado: "programado",
      enviarEn: new Date().toISOString(),
    });
    if (!disparo) {
      rCorreo.omitidos++;
      continue;
    }
    const variables = {
      ...construirVariables({ cliente: c }),
      codigo1: f.codigos[0],
      codigo2: f.codigos[1],
      codigo3: f.codigos[2],
      hasta: new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long" }).format(new Date(caduca)),
    };
    const ok = await ejecutarAccionReglaCorreo(regla, disparo.id, c, variables).catch(() => false);
    if (ok) rCorreo.enviados++;
    else {
      rCorreo.fallidos++;
      // Sin esto el disparo queda registrado y un reintento lo salta como
      // "omitido": el cliente nunca recibiría sus códigos por correo.
      await eliminarDisparoReglaCorreo(disparo.id);
    }
  }
  console.log("correo", rCorreo);
} catch (e) {
  console.log(`\n${(e as Error).message}`);
} finally {
  await sql.end();
  process.exit();
}
