import { NextRequest, NextResponse } from "next/server";
import { buscarPlanAMedias } from "@/lib/dataAccess/planAMedias";
import { normPlate } from "@/lib/helpers";
import { tieneModulo } from "@/lib/session";

export const runtime = "nodejs";

// Aviso del Operador al buscar una patente sin plan vigente (ver
// usePlanAMedias). Route Handler y no Server Action a propósito: Next despacha
// las acciones de a una por cliente, y con mala señal en el mesón esta consulta
// dejaba esperando al ingreso o al cobro que viene detrás.
export async function GET(request: NextRequest) {
  try {
    if (!(await tieneModulo("operador"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    const patente = normPlate(request.nextUrl.searchParams.get("patente"));
    return NextResponse.json({ plan: patente ? await buscarPlanAMedias(patente) : null });
  } catch (error) {
    console.error("Error en /api/operador/plan-a-medias", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
