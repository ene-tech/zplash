"use client";

import { useEffect, useState } from "react";

// "¿Cómo está la fila ahora?": una foto de cada cámara del local para que el
// cliente salga de la casa en un momento desocupado. Va en Inicio de la app,
// bajo la tarjeta de sellos (MiCuentaTab), para quien ya aceptó los avisos y la
// ubicación.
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

type Foto = { camara: number; url: string };

export function FilaEnVivo() {
  const [fotos, setFotos] = useState<Foto[]>([]);
  const hayFotos = fotos.length > 0;

  useEffect(() => {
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
  }, [hayFotos]);

  if (!hayFotos) return null;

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
