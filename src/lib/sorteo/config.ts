// Datos del sorteo vigente, compartidos por la página (/sorteo), las bases
// (/sorteo/bases), la API y los scripts. Sin "server-only": la página los
// muestra. Para la próxima edición se cambia todo acá (y SORTEO_ID, que
// separa a los participantes de una edición y otra).

export const SORTEO_ID = "enero-2027";
export const SORTEO_PREMIO = "100 lavados";
/** Fecha del sorteo, en texto para clientes. */
export const SORTEO_FECHA_TEXTO = "lunes 25 de enero de 2027";
export const SORTEO_FECHA_CORTA = "lunes 25 de enero";
/** Último instante para inscribirse: fin del 24-ene en Chile (horario de verano, UTC-3). */
export const SORTEO_CIERRE = "2027-01-24T23:59:59-03:00";
export const SORTEO_CIERRE_TEXTO = "domingo 24 de enero de 2027 a las 23:59";

/** Reparto del premio: 100 lavados = GANADORES × LAVADOS_POR_GANADOR. Lo usan
 * las bases y scripts/sorteo.mts al emitir los premios. */
export const SORTEO_GANADORES = 100;
export const SORTEO_LAVADOS_POR_GANADOR = 1;
/** Hasta cuándo pueden usar el premio los ganadores (fin del día en Chile). */
export const SORTEO_PREMIO_VALIDO_HASTA = "2027-02-28T23:59:59-03:00";
export const SORTEO_PREMIO_VALIDO_HASTA_TEXTO = "28 de febrero de 2027";

/** Días en que los ganadores canjean el premio (0 = domingo): de lunes a
 * jueves (decisión del usuario, 18-dic-2026). El descuento de $2.000 no
 * tiene restricción de días. */
export const SORTEO_DIAS_CANJE = [1, 2, 3, 4];
export const SORTEO_DIAS_CANJE_TEXTO = "de lunes a jueves";

/** Descuento de primera vez que reciben las patentes nuevas al inscribirse. */
export const SORTEO_CUPON_VALOR = 2000;
/** Propio del sorteo (decisión del usuario, 18-dic-2026), no el de config del descuento de primera vez. */
export const SORTEO_CUPON_DIAS = 30;
export const SORTEO_CUPON_LOTE = "Sorteo 100 lavados - Primera vez";

export function sorteoAbierto(ahora = new Date()): boolean {
  return ahora.getTime() <= new Date(SORTEO_CIERRE).getTime();
}
