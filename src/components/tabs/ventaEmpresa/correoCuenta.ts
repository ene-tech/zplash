import { correoDeCuenta, isValidEmail } from "@/lib/helpers";

/** Correo de la cuenta que recibe un cupón o descuento en "Mis tickets y
 * cupones" (ver cuponesDeLaCuentaWhere). Vacío = sin cuenta. Uno mal escrito o
 * de relleno ("notiene@gmail.com", que comparten decenas de fichas) se rechaza:
 * el código quedaría en una cuenta que no es de nadie.
 *
 * `deFicha`: es el de la ficha del cliente, no lo tipeó quien emite, así que no
 * frena la emisión aunque sea malo. */
export function leerCorreoCuenta(
  texto: string | undefined,
  deFicha = false
): { ok: true; email: string | undefined } | { ok: false; error: string } {
  const limpio = (texto || "").trim().toLowerCase();
  if (!limpio || deFicha) return { ok: true, email: limpio || undefined };
  if (!isValidEmail(limpio)) return { ok: false, error: "El correo no es válido" };
  if (!correoDeCuenta(limpio)) return { ok: false, error: "Ese correo es de relleno: no es la cuenta de ningún cliente" };
  return { ok: true, email: limpio };
}
