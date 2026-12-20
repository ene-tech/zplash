"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { loadDescuentosVencidos } from "@/lib/serverActions";
import type { Cupon } from "@/types";

/** Los descuentos vencidos sin usar que la carga inicial ya no trae (ver
 * cuponEnCargaInicial en @/lib/dataAccess/loadAll), para las pantallas que
 * muestran el historial completo de cupones.
 *
 * Van aparte y no se funden en `data.cupones`: un guardado armado antes de que
 * llegaran los daría por borrados (commitCupones borra lo que falta). */
export function useDescuentosVencidos() {
  const [vencidos, setVencidos] = useState<Cupon[]>([]);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  useEffect(() => {
    let cancelado = false;
    loadDescuentosVencidos().then(
      (filas) => {
        if (cancelado) return;
        setVencidos(filas);
        setEstado("listo");
      },
      () => {
        if (cancelado) return;
        setEstado("error");
        toast.error("No se pudieron cargar los descuentos vencidos: lo que ves está incompleto. Recarga la página.");
      }
    );
    return () => {
      cancelado = true;
    };
  }, []);
  const quitar = useCallback((id: string) => setVencidos((v) => v.filter((c) => c.id !== id)), []);
  return { vencidos, estado, quitar };
}
