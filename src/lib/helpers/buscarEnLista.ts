const simplificar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
const soloAlfanumerico = (s: string) => s.replace(/[^a-z0-9]/g, "");

/** ¿La opción calza con lo tipeado? Ignora mayúsculas y tildes, las palabras
 * pueden ir en cualquier orden, y los puntos o guiones no importan (un RUT
 * 76.123.456-7 aparece escribiendo 761234567). */
export function calzaBusqueda(texto: string, busqueda: string): boolean {
  const t = simplificar(texto);
  const compacto = soloAlfanumerico(t);
  return simplificar(busqueda)
    .split(/\s+/)
    .filter(Boolean)
    .every((palabra) => {
      if (t.includes(palabra)) return true;
      const p = soloAlfanumerico(palabra);
      // Solo con números: en texto, sin espacios calzarían letras de dos palabras distintas.
      return /\d/.test(p) && compacto.includes(p);
    });
}
