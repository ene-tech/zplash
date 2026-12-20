import { NextRequest, NextResponse } from "next/server";
import { rechazoSiNoEsCron } from "@/lib/cron";
import { responderComentariosSorteo } from "@/lib/instagram/linkSorteo";

export const runtime = "nodejs";
export const maxDuration = 60;

// Disparado cada 2 minutos por el cron de Vercel (vercel.json): a quien comenta
// LAVADO en Instagram le manda el link del sorteo por mensaje directo.
export async function GET(request: NextRequest) {
  const rechazo = rechazoSiNoEsCron(request);
  if (rechazo) return rechazo;
  return NextResponse.json({ ok: true, ...(await responderComentariosSorteo()) });
}
