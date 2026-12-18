import { esCorreoDeRelleno, esEmailEnviable, telefonoE164 } from "@/lib/helpers/validadores";

// Qué le falta a una ficha para participar en el sorteo. Todo cliente con
// nombre, correo y celular buenos participa automáticamente (decisión del
// usuario, 18-dic-2026): scripts/sorteo.mts los suma al bolillero al sortear.
// Lo usan el formulario (@/lib/sorteo/registro), Mi Cuenta y el script.

export type DatoSorteo = "nombre" | "correo" | "celular";

/** Solo letras: va al saludo de correos, a la ficha y a la lista de ganadores. */
export function limpiarNombre(nombre: string): string {
  return nombre
    .replace(/[^\p{L}\p{M}' -]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function correoUsableSorteo(email: string | null | undefined): email is string {
  return !!email?.trim() && esEmailEnviable(email) && !esCorreoDeRelleno(email);
}

export function datosFaltantesSorteo(f: { nombre?: string | null; email?: string | null; telefono?: string | null }): DatoSorteo[] {
  const faltan: DatoSorteo[] = [];
  if ((f.nombre || "").replace(/[^\p{L}]/gu, "").length < 2) faltan.push("nombre");
  if (!correoUsableSorteo(f.email)) faltan.push("correo");
  if (!telefonoE164(f.telefono)) faltan.push("celular");
  return faltan;
}
