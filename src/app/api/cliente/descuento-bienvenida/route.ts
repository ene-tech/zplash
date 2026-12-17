import { NextRequest, NextResponse } from "next/server";
import { origenValido } from "@/lib/csrf";
import { buscarClientePorPatente } from "@/lib/dataAccess/clientes";
import { emitirCuponDescuentoPrimeraVez, getConfig, patenteYaFueReferida } from "@/lib/dataAccess";
import { fmtCaducidad, fmtCLP, isValidEmail, isValidPatente, normPlate } from "@/lib/helpers";
import { envolverCorreoBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { loteReferido } from "@/lib/referidos";
import { telefonoTieneSmsDeCampana } from "@/lib/dataAccess/sms";
import { enviarSms, msisdnChile } from "@/lib/sms/enviar";

// Campaña con que queda el SMS en mensajes_sms: también es la llave del
// "uno por número" (ver telefonoTieneSmsDeCampana).
const CAMPANA_SMS = "landing-bienvenida";

export const runtime = "nodejs";

const LIMITE_IP = 5;
const VENTANA_IP_MS = 10 * 60 * 1000;

// Gemelo por web de la Opción 5 del bot de WhatsApp (ver @/lib/whatsapp/
// router): el visitante nuevo deja patente + correo en el pop-up de la
// landing y recibe el mismo cupón "descuento" de primera vez, con el monto y
// la vigencia de ConfigGlobal.descuentoPrimeraVezValor/DiasValidez (Web
// Settings → Menú Bot WhatsApp) — un solo lugar donde cambiar la promo para
// los dos canales.
//
// A diferencia del flujo de WhatsApp, NO crea un Cliente: acá no hay teléfono
// verificado, y una ficha a medias es exactamente lo que ensucia la base (ver
// scripts/auditar-datos-clientes.ts). Además, con ficha dejaría de contar como
// patente nueva antes de su primer lavado. El cupón queda atado a la patente
// —que es lo que el operador reconoce al llegar el auto, sin código, ver
// OperadorFoundResult— y el nombre y el correo capturados quedan en la bandeja
// de salida (Correo → Salida automática).
export async function POST(request: NextRequest) {
  if (!origenValido(request)) {
    return NextResponse.json({ ok: false, error: "Origen no permitido" }, { status: 403 });
  }
  if (await rateLimited(`descuento-bienvenida:${clienteIp(request)}`, LIMITE_IP, VENTANA_IP_MS)) {
    return NextResponse.json({ ok: false, error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
  }

  let body: { nombre?: unknown; patente?: unknown; email?: unknown; telefono?: unknown; ref?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }

  const patente = normPlate(typeof body.patente === "string" ? body.patente : "");
  const email = (typeof body.email === "string" ? body.email : "").trim().toLowerCase();
  if (!isValidPatente(patente)) {
    return NextResponse.json({ ok: false, error: "Patente inválida" }, { status: 400 });
  }
  if (!isValidEmail(email)) {
    return NextResponse.json({ ok: false, error: "Correo inválido" }, { status: 400 });
  }
  // El pop-up lo exige, la API no: una pestaña abierta con la versión anterior
  // todavía no lo manda. Solo letras: va al saludo de un correo que sale a una
  // dirección que escribió cualquiera, no puede colarse un link.
  const nombre = (typeof body.nombre === "string" ? body.nombre : "")
    .replace(/[^\p{L}\p{M}' -]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  // Celular opcional, solo para mandarle una copia por SMS: "9 1234 5678"
  // (sin el 56) o "09 1234 5678" también valen. Uno que no es celular chileno
  // no frena el descuento: simplemente no sale el SMS (smsEnviado: false).
  const digitos = (typeof body.telefono === "string" ? body.telefono : "").replace(/\D/g, "").replace(/^0+/, "");
  const msisdn = digitos ? msisdnChile(digitos.length === 9 ? "56" + digitos : digitos) : null;

  try {
    // Llegó por el link de un cliente (zplash.cl/?ref=PATENTE, ver
    // @/lib/referidos): el cupón queda marcado con quien lo invitó, para
    // premiarlo cuando el amigo lo use. Un ref que no es cliente se ignora en
    // silencio — el amigo igual recibe su descuento normal.
    const ref = normPlate(typeof body.ref === "string" ? body.ref : "");
    const referidor = ref && ref !== patente && isValidPatente(ref) ? await buscarClientePorPatente(ref) : null;

    // El descuento de primera vez es solo para patentes nuevas, pero el de
    // referido no (oct-2026): un cliente actual que pasa por el túnel también
    // cuenta. Eso sí, cada patente recibe un solo regalo de amigo, nueva o no:
    // si la invitan varios, solo el primero gana el premio.
    if (!referidor && (await buscarClientePorPatente(patente))) {
      return NextResponse.json(
        { ok: false, error: "Esa patente ya está registrada en ZPlash — el descuento es solo para la primera vez." },
        { status: 409 }
      );
    }
    if (referidor && (await patenteYaFueReferida(patente))) {
      return NextResponse.json(
        { ok: false, error: "Esa patente ya recibió su regalo de un amigo — es uno por patente." },
        { status: 409 }
      );
    }

    const config = await getConfig();
    const cupon = await emitirCuponDescuentoPrimeraVez({
      patente,
      valor: referidor ? config.descuentoReferidoValor : config.descuentoPrimeraVezValor,
      diasValidez: referidor ? config.descuentoReferidoDiasValidez : config.descuentoPrimeraVezDiasValidez,
      nombreLote: referidor ? loteReferido(referidor.patente) : "Web - Primera vez",
      creadoPor: "landing-web",
    });

    // El envío puede fallar (proveedor caído, dirección mala) sin invalidar el
    // descuento: el cupón ya existe y el pop-up muestra el código en pantalla.
    // Por eso `correoEnviado` viaja en la respuesta en vez de tumbar el 200 —
    // la UI solo cambia la frase de "te lo enviamos" a "anótalo".
    const envio = await enviarCorreoTransaccional({
      to: email,
      subject: `Tu descuento de ${fmtCLP(cupon.valor)} en tu ${referidor ? "próximo" : "primer"} lavado`,
      html: envolverCorreoBase(
        (nombre ? "¡Hola {{nombre}}! Te damos la bienvenida a ZPlash.\n\n" : "¡Bienvenido a ZPlash!\n\n") +
          "Tu descuento de **{{monto}}** ya quedó guardado en la patente {{patente}}.\n\n" +
          "Ahora solo llegar y pasar: lo aplicamos de forma automática en tu próxima visita, no tienes que mostrar nada.\n\n" +
          "Código de respaldo: **{{codigo}}** — válido hasta el {{fecha}} (incluido).",
        {
          nombre,
          monto: fmtCLP(cupon.valor),
          patente,
          codigo: cupon.codigo,
          fecha: fmtCaducidad(cupon.fechaCaducidad),
        }
      ),
    });

    // Copia por SMS (pedido del dueño, 26-oct-2026). El número no está
    // verificado: uno por celular, y un fallo no invalida el cupón.
    let smsEnviado = false;
    if (msisdn && !(await telefonoTieneSmsDeCampana(msisdn, CAMPANA_SMS))) {
      const sms = await enviarSms({
        telefono: msisdn,
        texto: `ZPlash: tu descuento de ${fmtCLP(cupon.valor)} para la patente ${patente} ya quedo guardado! Tu codigo de respaldo es: ${cupon.codigo}, valido hasta el ${fmtCaducidad(cupon.fechaCaducidad)} (incluido). Te esperamos!`,
        campana: CAMPANA_SMS,
        enviadoPor: "landing-web",
      }).catch((error) => {
        console.error("No se pudo mandar el SMS del descuento de bienvenida", error);
        return { ok: false };
      });
      smsEnviado = sms.ok;
    }

    return NextResponse.json({
      ok: true,
      codigo: cupon.codigo,
      valor: cupon.valor,
      fechaCaducidad: cupon.fechaCaducidad,
      correoEnviado: envio.ok,
      smsEnviado,
    });
  } catch (error) {
    console.error("Error emitiendo descuento de bienvenida", error);
    return NextResponse.json({ ok: false, error: "Error de servidor" }, { status: 500 });
  }
}
