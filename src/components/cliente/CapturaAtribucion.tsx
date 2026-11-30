"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { esPanelInterno, EVENTO_CONSENTIMIENTO, leerConsentimiento, navegadorExcluido } from "@/lib/analitica";
import {
  aplicarConsentimiento,
  COOKIE_ATRIBUCION,
  incorporarVisita,
  MAX_EDAD_COOKIE_S,
  parsearAtribucion,
  serializarAtribucion,
  toqueDesdeParams,
  esCookieMeta,
} from "@/lib/atribucion/visita";

// Guarda utm_* y fbclid de la URL en una cookie de primera parte para que el
// checkout (/api/pagos/webpay/crear y /api/pagos/oneclick/inscribir) la pueda
// leer aunque el regreso desde Transbank sea un POST cruzado, que no trae
// esta cookie. La lógica de primera/última y del consentimiento está en
// @/lib/atribucion/visita.

function leerCookie(): string | null {
  const prefijo = `${COOKIE_ATRIBUCION}=`;
  const parte = document.cookie.split("; ").find((c) => c.startsWith(prefijo));
  return parte ? parte.slice(prefijo.length) : null;
}

function escribirCookie(valor: string | null) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  if (!valor) {
    document.cookie = `${COOKIE_ATRIBUCION}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    return;
  }
  document.cookie = `${COOKIE_ATRIBUCION}=${encodeURIComponent(valor)}; Path=/; Max-Age=${MAX_EDAD_COOKIE_S}; SameSite=Lax${secure}`;
}

function cookieMeta(nombre: "_fbc" | "_fbp"): string | undefined {
  const prefijo = `${nombre}=`;
  const parte = document.cookie.split("; ").find((c) => c.startsWith(prefijo));
  if (!parte) return undefined;
  let valor = parte.slice(prefijo.length);
  try {
    valor = decodeURIComponent(valor);
  } catch {
    return undefined;
  }
  return esCookieMeta(valor) ? valor : undefined;
}

function capturar() {
  try {
    if (esPanelInterno()) return;
    if (navegadorExcluido()) {
      escribirCookie(null);
      return;
    }
    const ahora = Date.now();
    const params = new URLSearchParams(window.location.search);
    const toque = toqueDesdeParams(params, window.location.pathname, ahora);
    const previa = incorporarVisita(parsearAtribucion(leerCookie(), ahora), toque, ahora);
    const aceptado = leerConsentimiento() === "aceptado";
    // _fbp/_fbc solo se leen con el consentimiento aceptado: son las cookies del píxel.
    const meta = aceptado ? { fbc: cookieMeta("_fbc"), fbp: cookieMeta("_fbp") } : {};
    const siguiente = aplicarConsentimiento(previa, meta, aceptado, ahora);
    escribirCookie(siguiente ? serializarAtribucion(siguiente) : null);
  } catch (error) {
    console.error("No se pudo guardar la marca de la visita", error);
  }
}

export default function CapturaAtribucion() {
  const pathname = usePathname();
  const qs = useSearchParams().toString();

  useEffect(() => {
    capturar();
    const alConsentir = () => {
      capturar();
      // El píxel escribe _fbp/_fbc recién cuando termina de cargar.
      window.setTimeout(capturar, 1500);
    };
    window.addEventListener(EVENTO_CONSENTIMIENTO, alConsentir);
    return () => window.removeEventListener(EVENTO_CONSENTIMIENTO, alConsentir);
  }, [pathname, qs]);

  return null;
}
