import { NextRequest, NextResponse } from "next/server";
import { rechazoSiNoEsCron } from "@/lib/cron";
import { enviarPushAGerencia } from "@/lib/push/enviar";
import { saldoLabsMobile } from "@/lib/sms/enviar";

export const runtime = "nodejs";

/** Bajo esto se avisa (pedido del usuario, 18-dic-2026). Con ~500 SMS al día
 * a 0,266 créditos cada uno, 1.000 créditos son unos 7 días. */
const UMBRAL_SALDO_SMS = 1000;

// Disparado por el cron de Vercel (vercel.json) una vez al día en la mañana.
// Desde dic-2026 sin saldo no solo dejan de salir campañas: la agenda web no
// puede confirmar reservas (código por SMS, ver /api/agenda/reservar). Bajo el
// umbral avisa por push a Gerencia, todos los días hasta que se recargue.
export async function GET(request: NextRequest) {
  const rechazo = rechazoSiNoEsCron(request);
  if (rechazo) return rechazo;

  const saldo = await saldoLabsMobile();
  if ("error" in saldo) {
    console.error("No se pudo leer el saldo de LabsMobile", saldo.error);
    return NextResponse.json({ ok: false, error: saldo.error }, { status: 502 });
  }
  const bajo = saldo.creditos < UMBRAL_SALDO_SMS;
  let avisado = false;
  if (bajo) {
    const sms = Math.floor(saldo.creditos / saldo.creditosPorSms);
    avisado = await enviarPushAGerencia({
      title: "Queda poco saldo de SMS",
      body: `LabsMobile tiene ${Math.floor(saldo.creditos).toLocaleString("es-CL")} créditos (unos ${sms.toLocaleString("es-CL")} SMS). Sin saldo no salen campañas ni se pueden confirmar horas de la agenda web.`,
      url: "/admin",
    });
    if (!avisado) console.error("Saldo de SMS bajo y el aviso a Gerencia no llegó", saldo.creditos);
  }
  return NextResponse.json({ ok: true, creditos: saldo.creditos, bajo, avisado });
}
