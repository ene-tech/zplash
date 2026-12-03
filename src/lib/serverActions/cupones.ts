"use server";

import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { cupones } from "@/db/schema";
import * as dataAccess from "@/lib/dataAccess";
import {
  beneficioCupon,
  esEmailEnviable,
  fmtCaducidad,
  formatTelefono,
  isValidTelefono,
  MODULOS_BORRAN_CUPONES,
  MODULOS_CREAN_CUPONES,
} from "@/lib/helpers";
import { envolverCorreoBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { sesionActual, tieneAlgunModulo, tieneSesionValida } from "@/lib/session";
import { enviarSms } from "@/lib/sms/enviar";
import { enviarMensajeTexto } from "@/lib/whatsapp/enviar";
import type { Cupon, Ingreso, Venta } from "@/types";

// No hay un módulo "cupones" en la UI: el permiso sale de las pantallas que
// los emiten y canjean (ver MODULOS_CREAN_CUPONES). Antes bastaba una sesión
// válida, lo que desde que existe el módulo "pos" dejaba a un cajero de
// tienda emitirse un vale de lavado gratis.
export async function upsertCupones(rows: Cupon[]): Promise<boolean> {
  if (!(await tieneAlgunModulo(MODULOS_CREAN_CUPONES))) return false;
  return dataAccess.upsertCupones(rows);
}

/** Regla de patentes vigente en la base de un ticket ([] = cualquier patente;
 * null = sin permiso o el código no existe). El dueño de un Pack de Tickets la
 * puede cambiar desde Mi Cuenta (/regla-patentes) mientras el mesón sigue con
 * la copia que cargó al abrir: el canje la consulta justo antes de validar
 * (ver conReglaVigente en @/components/operador/reglaVigente). */
export async function reglaPatentesVigente(codigo: string): Promise<string[] | null> {
  if (!(await tieneAlgunModulo(MODULOS_CREAN_CUPONES))) return null;
  const [fila] = await getDb()
    .select({ patentes: cupones.patentesAutorizadas })
    .from(cupones)
    .where(eq(cupones.codigo, codigo))
    .limit(1);
  return fila ? fila.patentes || [] : null;
}

/** El cupón de un código, buscado en la base. El mesón solo tiene en memoria
 * los cupones vivos y los canjeados hace poco (ver loadCore): sin esta
 * consulta, un código viejo —o uno emitido hace un instante en otra máquina—
 * se le mostraba al operador como "Código no encontrado". Mismo permiso que
 * reglaPatentesVigente: son las pantallas que canjean. */
export async function buscarCuponPorCodigo(codigo: string): Promise<Cupon | null> {
  if (!(await tieneAlgunModulo(MODULOS_CREAN_CUPONES))) return null;
  return dataAccess.obtenerCuponPorCodigo(codigo.trim().toUpperCase());
}

/** Canjes previos del lote para la regla "un cupón por patente" (ver
 * cuponesUsadosDelLote en @/lib/dataAccess/cupones). */
export async function cuponesUsadosDelLote(nombreLote: string): Promise<Cupon[]> {
  if (!(await tieneAlgunModulo(MODULOS_CREAN_CUPONES))) return [];
  return dataAccess.cuponesUsadosDelLote(nombreLote);
}

/** Lo que "Consultar código" del mesón necesita de un código: el cupón y
 * dónde se usó (ver usosDeCodigo en @/lib/dataAccess/loadAll). */
export async function consultarCodigo(
  codigo: string
): Promise<{ cupon: Cupon | null; ventas: Venta[]; ingresos: Ingreso[] }> {
  if (!(await tieneAlgunModulo(MODULOS_CREAN_CUPONES))) return { cupon: null, ventas: [], ingresos: [] };
  const limpio = codigo.trim().toUpperCase();
  const [cupon, usos] = await Promise.all([dataAccess.obtenerCuponPorCodigo(limpio), dataAccess.usosDeCodigo(limpio)]);
  return { cupon, ...usos };
}

export async function deleteCupones(ids: string[]): Promise<boolean> {
  if (!(await tieneAlgunModulo(MODULOS_BORRAN_CUPONES))) return false;
  return dataAccess.deleteCupones(ids);
}

/** Condiciones de uso en una línea, para que el cliente sepa si puede
 * regalarlo. Un "vale" sin `patentesAutorizadas` lo canjea cualquier auto
 * (ver patenteAutorizadaParaCupon). Va pegado al beneficio en el template
 * (su texto está aprobado y fijo en Meta, ver crear-template-entrega-cupon),
 * por eso sin saltos de línea: Meta rechaza variables con 
. */
function condicionesCupon(c: Cupon): string {
  if (c.tipo !== "vale") return "un solo uso";
  if (!c.patentesAutorizadas?.length) return "válido para cualquier vehículo, lo puedes compartir con quien quieras, un solo uso";
  return `válido solo para la patente ${c.patentesAutorizadas.join(", ")}, un solo uso`;
}

export type CanalEnvioCupon = "whatsapp" | "correo" | "sms";

/** Entrega al cliente el código de un cupón de su ficha por los canales
 * pedidos (el operador elige uno con su botón; el cupón recién generado sale
 * por WhatsApp y correo). Devuelve un resultado en texto por canal, en el
 * mismo orden, porque seguido un canal no aplica (la mitad de las fichas no
 * tiene correo) y el operador tiene que ver cuál llegó y cuál no antes de
 * dejar ir al cliente.
 *
 * El contenido se arma con lo que hay en la base, no con lo que manda el
 * navegador: la Server Action es un POST alcanzable directo (ver el
 * comentario del barrel), y `codigo` + `clienteId` + los canales son lo único
 * que se acepta de afuera. */
export async function enviarCuponAlCliente(clienteId: string, codigo: string, canales: CanalEnvioCupon[]): Promise<string[]> {
  if (!(await tieneSesionValida())) return ["Sin sesión"];
  const sesion = await sesionActual();

  const [cliente] = await dataAccess.getClientesByIds([clienteId]);
  const cupon = await dataAccess.obtenerCuponPorCodigo(codigo.trim().toUpperCase());
  if (!cliente || !cupon) return ["Cupón no encontrado"];

  const beneficio = `${beneficioCupon(cupon)} (${condicionesCupon(cupon)})`;
  // Va en "válido hasta el {vence}" en los tres canales.
  const vence = `${fmtCaducidad(cupon.fechaCaducidad)} (incluido)`;
  const nombre = cliente.nombre || "";

  const resultados: string[] = [];
  for (const canal of canales) {
    if (canal === "correo") resultados.push(await enviarPorCorreo(cliente.email, cliente.id, nombre, cupon.codigo, beneficio, vence));
    else if (canal === "whatsapp")
      resultados.push(await enviarPorWhatsapp(cliente.telefono, nombre, cupon.codigo, beneficio, vence, sesion?.nombre));
    else if (canal === "sms")
      resultados.push(await enviarPorSms(cliente.telefono, cliente.id, nombre, cupon.codigo, beneficio, vence, sesion?.nombre));
  }
  return resultados;
}

async function enviarPorSms(
  telefono: string | undefined,
  clienteId: string,
  nombre: string,
  codigo: string,
  beneficio: string,
  vence: string,
  enviadoPor: string | undefined
): Promise<string> {
  if (!telefono?.trim()) return "Sin teléfono en la ficha";
  // enviarSms normaliza a GSM-7, junta todo en una línea y agrega el pie de baja.
  const envio = await enviarSms({
    telefono,
    texto: `Hola ${nombre}, tu ${beneficio.toLowerCase()} en ZPlash. Codigo ${codigo}, valido hasta el ${vence}.`,
    campana: "entrega-cupon",
    clienteId,
    enviadoPor,
  });
  return envio.ok ? `SMS enviado a ${telefono}` : `SMS no enviado (${envio.error || "error"})`;
}

async function enviarPorCorreo(
  email: string | undefined,
  clienteId: string,
  nombre: string,
  codigo: string,
  beneficio: string,
  vence: string
): Promise<string> {
  if (!esEmailEnviable(email)) return email ? "Correo inválido en la ficha" : "Sin correo en la ficha";
  const envio = await enviarCorreoTransaccional({
    to: email!.trim(),
    subject: `Tu código ZPlash: ${codigo}`,
    html: envolverCorreoBase(
      "Hola {{nombre}}, te dejamos tu **{{beneficio}}** en ZPlash.\n\n" +
        "Código: **{{codigo}}**\n\n" +
        "Válido hasta el {{vence}} — muéstralo al llegar, o revísalo cuando quieras en “Mis tickets y cupones” dentro de Mi Cuenta.",
      { nombre, beneficio, codigo, vence }
    ),
    clienteId,
  });
  return envio.ok ? `Correo enviado a ${email}` : `Correo no enviado (${envio.error || "error"})`;
}

async function enviarPorWhatsapp(
  telefono: string | undefined,
  nombre: string,
  codigo: string,
  beneficio: string,
  vence: string,
  enviadoPor: string | undefined
): Promise<string> {
  if (!telefono?.trim() || !isValidTelefono(telefono)) return telefono?.trim() ? "Teléfono inválido en la ficha" : "Sin teléfono en la ficha";
  const numero = formatTelefono(telefono);

  try {
    // Solo dentro de la ventana de 24h (el cliente nos escribió), donde el
    // texto libre no se cobra. Fuera de ella no se manda el template: desde
    // oct-2026 no iniciamos conversaciones por WhatsApp, el cupón va por correo.
    const conversacion = await dataAccess.buscarOCrearConversacion(numero);
    if (!(await dataAccess.dentroVentana24h(conversacion.id))) return "WhatsApp no enviado (el cliente no ha escrito en 24 h; va solo por correo)";
    const mensaje = await enviarMensajeTexto(
      numero,
      `Hola ${nombre}! Te dejamos tu ${beneficio.toLowerCase()} en ZPlash 🚗\n\nCódigo: ${codigo}\nVálido hasta el ${vence}.`,
      enviadoPor
    );
    return mensaje.estado === "enviado" ? `WhatsApp enviado a ${numero}` : `WhatsApp no enviado (${mensaje.error || "error"})`;
  } catch (error) {
    console.error("Error enviando el cupón por WhatsApp", codigo, error);
    return "WhatsApp no enviado (error)";
  }
}
