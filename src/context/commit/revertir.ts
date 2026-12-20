import { diffPorId } from "./shared";

type Fila = { id: string };

function esListaDeFilas(valor: unknown): valor is Fila[] {
  return Array.isArray(valor) && valor.every((x) => typeof x === "object" && x !== null && typeof (x as Fila).id === "string");
}

/** Deshace en pantalla un commit que no se pudo guardar, sin tocar nada más.
 *
 * Antes se volvía al estado completo de antes del commit: si mientras tanto
 * había llegado el historial, o se había guardado otra cosa, también eso
 * desaparecía de la pantalla hasta recargar. Acá se devuelven solo las claves
 * del patch y, en las listas, solo las filas que ese commit agregó, cambió o
 * borró. */
export function revertirPatch<T extends object>(actual: T, previo: T, patch: Partial<T>): T {
  const resultado = { ...actual };
  for (const clave of Object.keys(patch) as (keyof T)[]) {
    const antes = previo[clave];
    const enviado = patch[clave];
    const ahora = actual[clave];
    if (ahora === enviado || !esListaDeFilas(antes) || !esListaDeFilas(enviado) || !esListaDeFilas(ahora)) {
      resultado[clave] = antes;
      continue;
    }
    const antesPorId = new Map(antes.map((x) => [x.id, x]));
    const { cambiados, eliminados } = diffPorId<Fila>(antes, enviado);
    const tocadas = new Set(cambiados.map((x) => x.id));
    const filas = ahora.flatMap((x) => {
      if (!tocadas.has(x.id)) return [x];
      const original = antesPorId.get(x.id);
      return original ? [original] : [];
    });
    const presentes = new Set(filas.map((x) => x.id));
    const repuestas = eliminados.filter((id) => !presentes.has(id)).map((id) => antesPorId.get(id)!);
    resultado[clave] = [...repuestas, ...filas] as T[keyof T];
  }
  return resultado;
}
