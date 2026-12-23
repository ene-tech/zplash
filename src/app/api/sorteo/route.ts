import { NextRequest, NextResponse } from "next/server";
import { origenValido } from "@/lib/csrf";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { COOKIE_ATRIBUCION, parsearAtribucion, toqueVigente } from "@/lib/atribucion/visita";
import { enviarCorreo } from "@/lib/buzon/enviar";
import { envolverHtmlBase } from "@/lib/mailing/plantillaBase";
import { enviarSms } from "@/lib/sms/enviar";
import { SORTEO_PREMIO } from "@/lib/sorteo/config";
import {
  CAMPANA_SMS_CODIGO_SORTEO,
  emitirCodigosSorteo,
  textoSmsCodigoSorteo,
  verificarCodigosSorteo,
} from "@/lib/sorteo/codigos";
import {
  inscribirEnSorteo,
  normalizarEntradaSorteo,
  respuestaSinCodigos,
  type OrigenSorteo,
} from "@/lib/sorteo/registro";

export const runtime = "nodejs";

/** Última marca de campaña de la visita (la que dejó CapturaAtribucion), la
 * misma con la que se cuentan las ventas web. Sin marca, null. */
function origenDeLaVisita(request: NextRequest): OrigenSorteo | null {
  const ahora = Date.now();
  const guardada = parsearAtribucion(request.cookies.get(COOKIE_ATRIBUCION)?.value, ahora);
  const t = toqueVigente(guardada?.ultima, ahora);
  if (!t) return null;
  return {
    utmSource: t.utm_source ?? null,
    utmMedium: t.utm_medium ?? null,
    utmCampaign: t.utm_campaign ?? null,
    utmContent: t.utm_content ?? null,
    fbclid: t.fbclid ?? null,
  };
}

async function enviarCodigoPorCorreo(email: string, codigo: string) {
  return enviarCorreo({
    para: [email],
    asunto: `${codigo} es tu código para participar en el sorteo de ZPlash`,
    html: envolverHtmlBase(
      `
      <p style="margin:0 0 20px;">Tu código para participar en el sorteo de <strong>${SORTEO_PREMIO}</strong> es:</p>
      <p style="margin:0 0 20px; font-size:32px; font-weight:bold; letter-spacing:8px; color:#262320;">${codigo}</p>
      <p style="margin:0;">Vence en 10 minutos. También te mandamos otro código por SMS a tu celular: necesitas los dos. Si no lo pediste, ignora este correo.</p>
      `,
      { boton: false }
    ),
  });
}

const MUCHOS_CODIGOS = "Pediste muchos códigos. Espera un rato e intenta de nuevo.";
/** Tope de SMS de código por día entre todos: el formulario es público y cada
 * SMS cuesta. Holgado para las inscripciones de verdad (~50 al día a fines
 * de dic-2026); si se llena, nadie más puede inscribirse hasta el otro día. */
const TOPE_SMS_DIARIO = 300;

// Inscripción al sorteo desde /sorteo, en dos pasos con el mismo cuerpo
// (desde el 23-dic-2026, decisión del usuario):
//  1. Sin códigos: revisa los datos y manda un código de 6 dígitos al correo y
//     otro por SMS al celular. Responde { estado: "codigos", comprobante }.
//     Si no hace falta mandarlos (patente bloqueada, que ya participa o de un
//     cliente con otros datos) responde de una vez (ver respuestaSinCodigos).
//  2. Con codigoCorreo, codigoSms y el comprobante: si los dos son los que se
//     mandaron para ESOS mismos datos, inscribe (ver inscribirEnSorteo).
export async function POST(request: NextRequest) {
  if (!origenValido(request)) return NextResponse.json({ estado: "error", error: "Origen no permitido" }, { status: 403 });
  const ip = clienteIp(request);
  if (await rateLimited(`sorteo:${ip}`, 20, 10 * 60 * 1000)) {
    return NextResponse.json({ estado: "error", error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ estado: "error", error: "JSON inválido" }, { status: 400 });
  }
  const texto = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
  if (body.acepto !== true) {
    return NextResponse.json({ estado: "error", error: "Para participar tienes que aceptar las bases del sorteo." });
  }

  const entrada = {
    nombre: texto(body.nombre),
    email: texto(body.email),
    telefono: texto(body.telefono),
    patente: texto(body.patente),
  };
  const codigoCorreo = texto(body.codigoCorreo, 20).replace(/\D/g, "");
  const codigoSms = texto(body.codigoSms, 20).replace(/\D/g, "");
  const comprobante = texto(body.comprobante, 600);

  try {
    const d = normalizarEntradaSorteo(entrada);
    if ("error" in d) return NextResponse.json({ estado: "error", error: d.error });

    if (!comprobante) {
      // Cada pedido manda un correo y un SMS (que cuesta) a datos que quizá no
      // son de quien pide: pocos por conexión, por celular y por correo. La
      // conexión va primero para que un pedido que ella rechaza no gaste el
      // cupo del celular o del correo (que pueden ser de otra persona).
      if (await rateLimited(`sorteo-codigos-ip:${ip}`, 6, 60 * 60 * 1000)) {
        return NextResponse.json({ estado: "error", error: MUCHOS_CODIGOS }, { status: 429 });
      }
      const sinCodigos = await respuestaSinCodigos(d);
      if (sinCodigos) return NextResponse.json(sinCodigos);
      if (
        (await rateLimited(`sorteo-codigos-tel:${d.telefono}`, 3, 60 * 60 * 1000)) ||
        (await rateLimited(`sorteo-codigos-mail:${d.email}`, 3, 60 * 60 * 1000))
      ) {
        return NextResponse.json({ estado: "error", error: MUCHOS_CODIGOS }, { status: 429 });
      }
      if (await rateLimited("sorteo-codigos-sms", TOPE_SMS_DIARIO, 24 * 60 * 60 * 1000)) {
        console.error("Sorteo: se llenó el tope diario de SMS de código");
        return NextResponse.json({ estado: "error", error: "Por hoy no podemos mandar más códigos. Intenta de nuevo mañana." }, { status: 429 });
      }
      const emitido = emitirCodigosSorteo(d);
      // Primero el correo (gratis): si falla, no se paga un SMS que no sirve.
      const correo = await enviarCodigoPorCorreo(d.email, emitido.codigoCorreo).catch((e) => ({ ok: false as const, error: String(e) }));
      if (!correo.ok) {
        console.error("Sorteo: no salió el correo con el código", correo);
        return NextResponse.json({ estado: "error", error: "No pudimos enviarte el código por correo. Revisa que esté bien escrito e intenta de nuevo." }, { status: 502 });
      }
      const sms = await enviarSms({
        telefono: d.telefono,
        texto: textoSmsCodigoSorteo(emitido.codigoSms),
        campana: CAMPANA_SMS_CODIGO_SORTEO,
        enviadoPor: "Sorteo",
      }).catch((e) => ({ ok: false, error: String(e) }));
      if (!sms.ok) {
        console.error("Sorteo: no salió el SMS con el código", sms.error);
        return NextResponse.json({ estado: "error", error: "No pudimos enviarte el SMS con el código. Revisa tu celular e intenta de nuevo en unos minutos." }, { status: 502 });
      }
      return NextResponse.json({ estado: "codigos", comprobante: emitido.comprobante });
    }

    // 5 intentos cada 15 minutos por celular y por correo: con dos códigos de
    // 6 dígitos en una sola firma no alcanza para adivinar.
    if (
      (await rateLimited(`sorteo-verificar-tel:${d.telefono}`, 5, 15 * 60 * 1000)) ||
      (await rateLimited(`sorteo-verificar-mail:${d.email}`, 5, 15 * 60 * 1000))
    ) {
      return NextResponse.json({ estado: "error", error: "Demasiados intentos con los códigos. Pide unos nuevos en unos minutos." }, { status: 429 });
    }
    const verificado = verificarCodigosSorteo(comprobante, d, codigoCorreo, codigoSms);
    if (verificado !== "ok") {
      return NextResponse.json({
        estado: "error",
        error: verificado === "vencido" ? "Los códigos vencieron. Pide unos nuevos." : "Algún código no es correcto. Revisa el del correo y el del SMS.",
      });
    }

    const resultado = await inscribirEnSorteo(entrada, origenDeLaVisita(request));
    return NextResponse.json(resultado);
  } catch (error) {
    console.error("Error inscribiendo en el sorteo", error);
    return NextResponse.json({ estado: "error", error: "Error de servidor, intenta de nuevo" }, { status: 500 });
  }
}
