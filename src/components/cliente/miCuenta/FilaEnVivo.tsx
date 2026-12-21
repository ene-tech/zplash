"use client";

import { useEffect, useState } from "react";
import { distanciaMetros } from "@/lib/helpers";

// "¿Cómo está la fila ahora?": una foto de cada cámara del local para que el
// cliente salga de la casa en un momento desocupado. Va en Inicio de la app,
// bajo la tarjeta de sellos (MiCuentaTab), para quien ya aceptó los avisos y la
// ubicación y está a menos de 20 km del local (ver RADIO_CAMARA_M).
//
// Son fotos que se refrescan, no un video en vivo, a propósito: la pregunta
// que hay que contestar es "¿cuántos autos hay?", y una imagen cada 10s la
// contesta sin RTSP/HLS ni transcodificación. Las sube un celular del local a
// /api/camara/fila (ver scripts/subir-foto-fila-android.sh).
//
// Mientras ninguna cámara tenga foto de recién, o fuera del horario del local,
// /api/cliente/fila devuelve la lista vacía y acá no se muestra nada.
const REFRESCO_MS = 10_000;
// Sin fotos solo se mira si hay algo que mostrar (abrió el local, volvió la red).
const REVISION_MS = 60_000;

// Desde 21-dic-2026 (pedido del dueño) la cámara solo se ve a no más de 20 km
// del local. La cuenta se hace acá, en el teléfono: la ubicación no se manda al
// servidor, que es lo que promete /privacidad ("no recibimos ni guardamos tu
// ubicación"). La lee el navegador de la app con el permiso que ya dio en
// "Activar avisos", así que no aparece ningún aviso nuevo.
const RADIO_CAMARA_M = 20_000;

function posicionActual(): Promise<GeolocationPosition | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
      enableHighAccuracy: false,
      maximumAge: 5 * 60_000,
      timeout: 20_000,
    });
  });
}

/** Sin ubicación (GPS apagado, permiso quitado) o sin la zona del local
 * cargada en Configuración, no se muestra la cámara. */
async function cercaDelLocal(): Promise<boolean> {
  try {
    const [zona, pos] = await Promise.all([
      fetch("/api/app/geocerca").then((r) => (r.ok ? (r.json() as Promise<{ activa: boolean; lat?: number; lng?: number }>) : null)),
      posicionActual(),
    ]);
    if (!zona?.activa || zona.lat == null || zona.lng == null || !pos) return false;
    return distanciaMetros(pos.coords.latitude, pos.coords.longitude, zona.lat, zona.lng) <= RADIO_CAMARA_M;
  } catch {
    return false;
  }
}

type Foto = { camara: number; url: string };

export function FilaEnVivo() {
  const [cerca, setCerca] = useState(false);
  const [fotos, setFotos] = useState<Foto[]>([]);
  const hayFotos = fotos.length > 0;

  // Se revisa al abrir y cada vez que vuelve a la app (pudo haberse movido).
  useEffect(() => {
    let cancelado = false;
    const revisar = () => {
      if (document.visibilityState !== "visible") return;
      cercaDelLocal().then((c) => {
        if (!cancelado) setCerca(c);
      });
    };
    revisar();
    document.addEventListener("visibilitychange", revisar);
    return () => {
      cancelado = true;
      document.removeEventListener("visibilitychange", revisar);
    };
  }, []);

  useEffect(() => {
    if (!cerca) return;
    let cancelado = false;

    const cargar = async () => {
      // Sin esto la app seguiría pidiendo las fotos en segundo plano toda la
      // tarde: no las ve nadie y firma direcciones nuevas cada 10s.
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/cliente/fila");
        const data = res.ok ? ((await res.json()) as { fotos: Foto[] }) : { fotos: [] };
        if (!cancelado) setFotos(data.fotos);
      } catch {
        if (!cancelado) setFotos([]);
      }
    };

    // Al llegar las primeras fotos esto corre de nuevo, solo para cambiar el
    // ritmo: no hace falta volver a pedirlas.
    if (!hayFotos) cargar();
    const id = setInterval(cargar, hayFotos ? REFRESCO_MS : REVISION_MS);
    document.addEventListener("visibilitychange", cargar);
    return () => {
      cancelado = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", cargar);
    };
  }, [hayFotos, cerca]);

  if (!cerca || !hayFotos) return null;

  return (
    <section className="app-fila">
      <h3>¿Cómo está la fila ahora?</h3>
      {fotos.map((f) => (
        // <img> y no next/image: la URL viene firmada y distinta cada 10s, así
        // que el optimizador de Next erraría el caché siempre y cobraría una
        // transformación por foto, para una imagen que ya sale del CDN de
        // Supabase en el tamaño que se muestra.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={f.camara} src={f.url} alt={`Cámara ${f.camara} del local en este momento`} />
      ))}
      <p>Se actualiza cada 10 segundos.</p>
    </section>
  );
}
