// Zonas del local con su propio QR del timbre: zplash.cl/timbre/<clave>.
// El aviso del mesón dice el nombre, así el operador va directo. Para agregar
// una zona basta con sumarla acá e imprimir su QR en /admin/timbre.
export const ZONAS_TIMBRE: Record<string, string> = {
  aspiradoras: "Aspiradoras",
  // Un QR por puesto de aspirado (dic-2026): el operador sabe a cuál ir.
  ...Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`aspirado-${i + 1}`, `Zona Aspirado ${i + 1}`])),
  tunel: "Túnel",
  tienda: "Tienda",
  local: "Local",
};

export function nombreZonaTimbre(clave: string): string | null {
  return Object.hasOwn(ZONAS_TIMBRE, clave) ? ZONAS_TIMBRE[clave] : null;
}
