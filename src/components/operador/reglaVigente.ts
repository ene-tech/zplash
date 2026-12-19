import { cuponVigente } from "@/lib/serverActions";
import type { Cupon } from "@/types";

/** El ticket como está hoy en la base, y no en la copia que el mesón cargó al
 * abrir. Entremedio pudo emitirse (regalo de fidelidad), usarse en otro equipo
 * o en la tienda, o cambiar la regla de patentes que el dueño de un Pack de
 * Tickets maneja desde Mi Cuenta. Además, como el canje guarda la fila
 * completa, así no pisa lo nuevo con lo viejo. Si la consulta falla (sin
 * conexión) queda la copia local: el canje igual va a necesitar red para
 * guardarse. `patente` es la que lo va a canjear (ver cuponVigente). */
export async function buscarCuponVigente(codigo: string, enMemoria?: Cupon, patente?: string): Promise<Cupon | undefined> {
  try {
    return (await cuponVigente(codigo, patente)) ?? enMemoria;
  } catch {
    return enMemoria;
  }
}

/** Lo mismo para un ticket que ya se tiene en memoria. */
export async function conReglaVigente(cupon: Cupon, patente: string): Promise<Cupon> {
  return (await buscarCuponVigente(cupon.codigo, cupon, patente)) ?? cupon;
}
