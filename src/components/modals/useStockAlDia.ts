import { useEffect, type RefObject } from "react";
import { useAppAcciones } from "@/context/AppContext";
import { leerStockInsumo, leerStockProducto } from "@/lib/serverActions";

/**
 * Al abrir la ficha trae el stock que dice la base: el de la pantalla es el de
 * cuando se cargó el panel y no sabe lo que se vendió después. Sin esto, un
 * conteo que calzaba con el número viejo se tomaba como "no lo cambió" y no se
 * guardaba. Lo que la persona ya haya escrito en el campo no se toca.
 */
export function useStockAlDia(
  tipo: "productos" | "insumos",
  item: { id: string; stock: number } | null,
  campo: RefObject<HTMLInputElement | null>
) {
  const { aplicarLocal } = useAppAcciones();
  const id = item?.id;
  const mostrado = String(item?.stock ?? 0);
  useEffect(() => {
    if (!id) return;
    let vigente = true;
    (tipo === "productos" ? leerStockProducto(id) : leerStockInsumo(id))
      .then((stock) => {
        if (!vigente || stock === null) return;
        const conStock = <T extends { id: string; stock: number }>(filas: T[]) => filas.map((f) => (f.id === id ? { ...f, stock } : f));
        aplicarLocal((actual) => (tipo === "productos" ? { productos: conStock(actual.productos) } : { insumos: conStock(actual.insumos) }));
        if (campo.current && campo.current.value === mostrado) campo.current.value = String(stock);
      })
      .catch((error) => console.error("No se pudo leer el stock al día", error));
    return () => {
      vigente = false;
    };
  }, [tipo, id, mostrado, campo, aplicarLocal]);
}
