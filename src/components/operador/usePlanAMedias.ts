"use client";

import { useEffect, useState } from "react";
import type { PlanAMedias } from "@/lib/helpers/planAMedias";

/** Plan a medio cerrar de la patente escaneada. Se pregunta por esa sola
 * patente (el mesón corre en celulares lentos) y, si la consulta falla, no se
 * muestra nada: es una ayuda, no puede trabar el ingreso. */
export function usePlanAMedias(patente: string, habilitado: boolean): PlanAMedias | null {
  // Guardado junto a la patente consultada: al cambiar de auto, la respuesta
  // anterior deja de valer al tiro.
  const [res, setRes] = useState<{ patente: string; plan: PlanAMedias | null } | null>(null);
  useEffect(() => {
    if (!habilitado || !patente) return;
    const control = new AbortController();
    fetch(`/api/operador/plan-a-medias?patente=${encodeURIComponent(patente)}`, { signal: control.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json && !control.signal.aborted) setRes({ patente, plan: json.plan });
      })
      .catch(() => {});
    return () => control.abort();
  }, [patente, habilitado]);
  return habilitado && res?.patente === patente ? res.plan : null;
}
