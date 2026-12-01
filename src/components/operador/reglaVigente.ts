import { cuponesUsadosDelLote, reglaPatentesVigente } from "@/lib/serverActions";
import { cuponDelLoteUsadoPorPatente } from "@/lib/helpers";
import type { Cupon } from "@/types";

/** El ticket con la regla de patentes que tiene hoy en la base, para validar
 * el canje con ella y no con la copia que el mesón cargó al abrir (el dueño
 * de un Pack de Tickets la cambia desde Mi Cuenta). Además, como el canje
 * guarda la fila completa del cupón, así no se pisa la regla nueva con la
 * vieja. Si la consulta falla (sin conexión) queda la copia local: el canje
 * igual va a necesitar red para guardarse. */
export async function conReglaVigente(cupon: Cupon): Promise<Cupon> {
  try {
    const patentes = await reglaPatentesVigente(cupon.codigo);
    if (patentes === null) return cupon;
    return { ...cupon, patentesAutorizadas: patentes.length ? patentes : undefined };
  } catch {
    return cupon;
  }
}

/**
 * El cupón del lote que esta patente ya canjeó, para la regla "un cupón por
 * patente" (ver cuponDelLoteUsadoPorPatente) — o undefined si puede canjear.
 *
 * Los canjes del lote se consultan a la base en vez de buscarlos en la copia
 * del mesón: loadCore solo trae los cupones usados de los últimos 90 días (ver
 * cuponesEnMemoriaWhere), así que un canje más viejo que eso dejaría pasar un
 * segundo cupón del mismo lote al mismo auto. Si la consulta falla se cae a lo
 * que haya en memoria, que es lo que se miraba antes.
 */
export async function loteYaCanjeadoPor(cupon: Cupon, patente: string, enMemoria: Cupon[]): Promise<Cupon | undefined> {
  if (!cupon.unCuponPorPatente) return undefined;
  const delLote = await cuponesUsadosDelLote(cupon.nombreLote).catch(() => null);
  return cuponDelLoteUsadoPorPatente(cupon, patente, delLote?.length ? delLote : enMemoria);
}
