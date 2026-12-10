import { redirect } from "next/navigation";
import { tieneSesionValida } from "@/lib/session";
import LetrerosAspirado from "@/components/operador/LetrerosAspirado";

// admin.zplash.cl/admin/timbre/letreros: un letrero horizontal (A4) por puesto
// de aspirado, con las reglas a la derecha y el QR del timbre a la izquierda.
export const dynamic = "force-dynamic";

export default async function LetrerosAspiradoPage() {
  if (!(await tieneSesionValida())) redirect("/admin");
  return <LetrerosAspirado />;
}
