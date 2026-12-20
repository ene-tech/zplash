import { NextRequest, NextResponse } from "next/server";
import { rechazoSiNoEsCron } from "@/lib/cron";
import { fmtCLP } from "@/lib/helpers";
import { pagosSinEntregar } from "@/lib/pagos";
import { enviarPushAGerencia } from "@/lib/push/enviar";

export const runtime = "nodejs";

/** Cuántos pagos caben en el texto de una notificación. */
const MAX_EN_AVISO = 4;

// Cron diario (vercel.json), media hora después del cobro de los planes. Un
// pago aprobado que no se pudo entregar solo quedaba en los logs: el cliente
// pagaba y nadie se enteraba hasta que reclamaba. Avisa todos los días durante
// una semana, o hasta que el pago quede con su venta (también la cargada a mano).
export async function GET(request: NextRequest) {
  const rechazo = rechazoSiNoEsCron(request);
  if (rechazo) return rechazo;

  const pagos = await pagosSinEntregar();
  let avisado = false;
  if (pagos.length) {
    const lista = pagos.slice(0, MAX_EN_AVISO).map((p) => `${p.patente || "sin patente"} ${fmtCLP(p.monto)}`);
    if (pagos.length > MAX_EN_AVISO) lista.push(`y ${pagos.length - MAX_EN_AVISO} más`);
    avisado = await enviarPushAGerencia({
      title: pagos.length === 1 ? "Un pago cobrado no se entregó" : `${pagos.length} pagos cobrados no se entregaron`,
      body: `${lista.join(", ")}. Pagaron por la web y no quedó su plan o lavado. Revisa la ficha y, si nadie lo cargó todavía, cárgalo a mano.`,
      url: "/admin",
    });
    if (!avisado) console.error("Pagos sin entregar y el aviso a Gerencia no llegó", pagos);
  }
  return NextResponse.json({ ok: true, pagos: pagos.length, avisado });
}
