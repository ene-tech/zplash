import "server-only";

import { celularDadoDeBaja, clienteIdsConSmsDeCampana, cuponesVigentesDeLote, getClientesByIds, getConfig } from "@/lib/dataAccess";
import { aplicarVariables } from "@/lib/helpers";
import { generarCuponesMasivos, variablesEnvioMasivo, type OpcionesOfertaMasivo } from "@/lib/whatsapp/masivo";
import type { Cupon, ResultadoEnvioMasivoSms } from "@/types";
import { enviarSms, msisdnChile } from "./enviar";
import { conCodigoDescuento, LARGO_CODIGO_BAJA, segmentosSms, textoFinalSms, urlLinkSms, VARIABLE_LINK_SMS } from "./texto";

/**
 * Envío masivo de un SMS de campaña: canal paralelo a WhatsApp, para
 * campañas donde la respuesta del cliente no importa y el template MARKETING
 * de Meta sale caro. A diferencia de WhatsApp, el texto es libre (no pasa por
 * aprobación) y usa las mismas variables {{nombre}}, {{patente}},
 * {{montoOferta}}, {{fechaVencimientoOferta}}, etc. que las plantillas (ver
 * construirVariables), con los mismos cupones por patente que el masivo de
 * WhatsApp (ver generarCuponesMasivos).
 *
 * Lo usan Web Settings → Mensajes Únicos (canal SMS) y los scripts de campaña:
 *   const r = await enviarMensajesMasivosSms({ campana: "primavera-2026-sms", texto, clienteIds, enviadoPor: "script" });
 *
 * `campana` es obligatoria: agrupa el envío para medirlo en mensajes_sms y
 * hace que reintentar no le mande dos veces lo mismo a nadie. A diferencia del
 * masivo de WhatsApp, respeta sinComunicacionAuto: el link de baja de cada SMS
 * marca justamente esa opción.
 */
export async function enviarMensajesMasivosSms(
  opts: OpcionesOfertaMasivo & {
    campana: string;
    texto: string;
    clienteIds: string[];
    enviadoPor?: string;
  }
): Promise<ResultadoEnvioMasivoSms> {
  const resultado: ResultadoEnvioMasivoSms = { total: 0, enviados: 0, fallidos: 0, sinTelefono: 0, omitidos: 0, repetidos: 0, segmentos: 0 };
  const campana = opts.campana.trim();
  if (!opts.clienteIds.length || !campana || !opts.texto.trim()) return resultado;

  const clientesEncontrados = await getClientesByIds(opts.clienteIds);
  resultado.total = clientesEncontrados.length;
  const yaEnviados = new Set(await clienteIdsConSmsDeCampana(campana, clientesEncontrados.map((c) => c.id)));
  const enviadoPor = opts.enviadoPor || "mensajes-masivos-sms";
  const deBaja = new Set<string>();
  for (const c of clientesEncontrados) if (c.sinComunicacionAuto || (await celularDadoDeBaja(c.telefono))) deBaja.add(c.id);

  const destinatarios = clientesEncontrados.filter((c) => {
    if (!c.telefono || !msisdnChile(c.telefono)) {
      resultado.sinTelefono++;
      return false;
    }
    if (deBaja.has(c.id)) {
      resultado.omitidos++;
      return false;
    }
    if (yaEnviados.has(c.id)) {
      resultado.repetidos++;
      return false;
    }
    return true;
  });
  if (!destinatarios.length) return resultado;

  // Reintentar la campaña vuelve a pasar por aquí a quienes les falló el SMS
  // (clienteIdsConSmsDeCampana no cuenta los fallidos): si ya tienen el cupón
  // del lote, vigente y sin usar, se les reenvía ese mismo. Sin esto cada
  // reintento les dejaba un cupón válido más.
  const nombreLote = `SMS masivo - ${campana}`;
  const cuponPorPatente = new Map<string, Cupon>();
  if (opts.accion === "cupon_descuento" && opts.cuponValor) {
    for (const c of await cuponesVigentesDeLote(nombreLote, destinatarios.map((d) => d.patente))) {
      if (c.patenteAsignada) cuponPorPatente.set(c.patenteAsignada, c);
    }
  }
  const sinCupon = destinatarios.filter((d) => !cuponPorPatente.has(d.patente));
  const cuponPorClienteId = await generarCuponesMasivos(sinCupon, opts, nombreLote, enviadoPor);
  if (!cuponPorClienteId) return { ...resultado, fallidos: destinatarios.length, cuponError: true };
  for (const d of destinatarios) {
    const previo = cuponPorPatente.get(d.patente);
    if (previo) cuponPorClienteId.set(d.id, previo);
  }

  const descuentoReferido = /\{\{descuentoReferido\}\}/.test(opts.texto) ? (await getConfig()).descuentoReferidoValor : undefined;

  for (const cliente of destinatarios) {
    // {{link}} pasa intacto: lo llena enviarSms con el código de ESTE mensaje.
    const variables = { ...variablesEnvioMasivo(cliente, cuponPorClienteId.get(cliente.id), opts, descuentoReferido), link: VARIABLE_LINK_SMS };
    // Con descuento, siempre su código aunque el texto no lo pida (ver conCodigoDescuento).
    const texto = conCodigoDescuento(aplicarVariables(opts.texto, variables), opts.accion === "cupon_descuento" ? cuponPorClienteId.get(cliente.id)?.codigo : undefined);
    const r = await enviarSms({ telefono: cliente.telefono!, texto, campana, clienteId: cliente.id, enviadoPor }).catch((error) => {
      console.error(`Error en envío masivo de SMS a cliente ${cliente.id}`, error);
      return { ok: false, error: "Error inesperado" };
    });
    if (r.ok) {
      resultado.enviados++;
      // Mismo cálculo que enviarSms; el código tiene largo fijo, así que
      // cualquier código da el mismo conteo.
      resultado.segmentos += segmentosSms(textoFinalSms(texto.split(VARIABLE_LINK_SMS).join(urlLinkSms("X".repeat(LARGO_CODIGO_BAJA)))));
    } else {
      resultado.fallidos++;
      resultado.primerError ??= r.error;
    }
  }
  return resultado;
}
