"use client";

import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAppData } from "@/context/AppContext";
import { useDescuentosVencidos } from "@/hooks/useDescuentosVencidos";
import { estadoCupon, fmtCaducidad, fmtCLP, patentesDeDescuento } from "@/lib/helpers";
import type { Cupon } from "@/types";

export function valorCupon(c: Cupon): string {
  if (c.tipo === "descuento") return c.esPorcentaje ? `${c.valor}%` : fmtCLP(c.valor);
  return c.valor > 0 ? fmtCLP(c.valor) : "Gratis";
}

// Listado de todos los cupones (vale + descuento) generados: búsqueda,
// eliminación, y export a Excel.
export function useCuponesList() {
  const { data, commit, aplicarLocal, patchUi } = useAppData();
  const { vencidos, estado, quitar } = useDescuentosVencidos();
  const [busqueda, setBusqueda] = useState("");

  // Con confirmación: el basurero borraba al primer clic y el 28-ago-2026, al
  // borrar un lote a clics seguidos, se llevó 8 tickets de la Promo
  // Reactivación ya enviados por correo. `email` solo lo tienen los que salieron
  // a un cliente (promo, Pack Empresa web), por eso el aviso extra.
  const eliminar = useCallback((cup: Cupon) => {
    patchUi({
      modal: {
        type: "confirm",
        mensaje: `¿Eliminar el ${cup.tipo === "descuento" ? "descuento" : "ticket"} ${cup.codigo} (${cup.nombreLote})?${
          cup.email ? `\nYa se le envió a ${cup.email}: dejará de funcionar en el local.` : ""
        }`,
        onConfirm: async () => {
          // Un descuento vencido no está en data.cupones, y commit() solo borra
          // lo que ve desaparecer: se agrega un instante para que lo borre (y
          // lo anote en la auditoría) igual que a cualquiera.
          aplicarLocal((actual) => (actual.cupones.some((x) => x.id === cup.id) ? {} : { cupones: [...actual.cupones, cup] }));
          const ok = await commit({ cupones: data.cupones.filter((x) => x.id !== cup.id) });
          if (ok) quitar(cup.id);
        },
      },
    });
  }, [data.cupones, commit, aplicarLocal, patchUi, quitar]);

  // Hay >10.000 cupones (oct-2026): ordenar y filtrar en cada render hacía que
  // escribir en cualquier campo de la pestaña tardara 15 s o más. Se ordena una
  // vez por cambio de data y la búsqueda se difiere para no frenar el teclado.
  const ordenados = useMemo(
    () => {
      const enMemoria = new Set(data.cupones.map((c) => c.id));
      return [...data.cupones, ...vencidos.filter((c) => !enMemoria.has(c.id))].sort(
        (a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime()
      );
    },
    [data.cupones, vencidos]
  );
  const q = useDeferredValue(busqueda).toLowerCase().trim();
  const filtrados = useMemo(
    () => (q ? ordenados.filter((c) => c.nombreLote.toLowerCase().includes(q) || c.codigo.toLowerCase().includes(q)) : ordenados),
    [ordenados, q]
  );

  const descargar = () => {
    // Con los vencidos en camino el Excel saldría a medias y sin avisar.
    if (estado !== "listo") {
      toast.error(
        estado === "cargando"
          ? "Todavía se están cargando los descuentos vencidos. Intenta de nuevo en unos segundos."
          : "No se pudieron cargar los descuentos vencidos: recarga la página antes de descargar."
      );
      return;
    }
    import("xlsx").then((XLSX) => {
      const filas = filtrados.map((c) => {
        const est = estadoCupon(c);
        return {
          Código: c.codigo,
          Tipo: c.tipo === "descuento" ? "Descuento" : "Vale",
          "N°": `${c.numeroLote}/${c.totalLote}`,
          Lote: c.nombreLote,
          "Valor c/u": valorCupon(c),
          "Válido hasta (incluido)": fmtCaducidad(c.fechaCaducidad),
          Estado: est.label,
          "Un cupón por patente": c.unCuponPorPatente ? "Sí" : "",
          "Un uso por patente": c.unUsoPorPatente ? "Sí" : "",
          "Solo clientes nuevos": c.soloClientesNuevos ? "Sí" : "",
          "Patente asignada": c.tipo === "descuento" ? patentesDeDescuento(c).join(", ") : c.patenteAsignada || "",
          "Patente de uso": c.unUsoPorPatente ? (c.patentesUsadas || []).join(", ") : c.patenteUso || "",
        };
      });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          filas.length
            ? filas
            : [
                {
                  Código: "",
                  Tipo: "",
                  "N°": "",
                  Lote: "",
                  "Valor c/u": "",
                  Caducidad: "",
                  Estado: "",
                  "Un cupón por patente": "",
                  "Un uso por patente": "",
                  "Solo clientes nuevos": "",
                  "Patente asignada": "",
                  "Patente de uso": "",
                },
              ]
        ),
        "Cupones"
      );
      XLSX.writeFile(wb, "cupones-venta-empresa.xlsx");
    });
  };

  return { busqueda, setBusqueda, filtrados, eliminar, descargar };
}
