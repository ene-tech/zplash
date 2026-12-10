import { redirect } from "next/navigation";
import { tieneSesionValida } from "@/lib/session";
import TimbreQrs from "@/components/operador/TimbreQrs";

// admin.zplash.cl/admin/timbre: los QR de cada zona para imprimir y el botón
// para que cada operador reciba el timbre en su celular (push).
export const dynamic = "force-dynamic";

export default async function TimbreAdminPage() {
  if (!(await tieneSesionValida())) redirect("/admin");
  return <TimbreQrs />;
}
