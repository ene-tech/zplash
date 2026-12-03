// Botón y lista de lo que incluye un plan, para su landing y su checkout (ver
// planVisual). Aparte para que se puedan usar sin cargar la tipografía.
export const BOTON_PLAN =
  "relative block w-full rounded-xl border border-[#E5AE00] bg-gradient-to-t from-[#F5B400] to-[#FFC72C] p-3.5 text-center text-lg font-semibold text-neutral-900 no-underline shadow-lg shadow-[#FFC72C]/50 transition-transform active:scale-[0.98]";

export function incluyePlan(lavados: number, lavadoExtra?: boolean) {
  return [
    `${lavados} lavados Full Túnel al mes`,
    "Aspirado autoservicio sin límite de tiempo",
    "Un ingreso al día",
    ...(lavadoExtra ? ["Lavado extra a $3.990 si te faltan"] : []),
    "Renovación automática con tu tarjeta",
    "Cancelas cuando quieras",
  ];
}
