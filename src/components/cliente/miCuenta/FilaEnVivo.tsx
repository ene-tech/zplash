"use client";

import { useEffect, useState } from "react";

// "¿Cómo está la fila ahora?": una foto de cada cámara del local para que el
// cliente salga de la casa en un momento desocupado. La muestra
// ActivarAvisosApp, en la app, a quien ya aceptó los avisos y la ubicación.
//
// Son fotos que se refrescan, no un video en vivo, a propósito: la pregunta
// que hay que contestar es "¿cuántos autos hay?", y una imagen cada 10s la
// contesta sin RTSP/HLS ni transcodificación. Las sube un celular del local a
// /api/camara/fila (ver scripts/subir-foto-fila-android.sh).
//
// Mientras ninguna cámara tenga foto de recién, o fuera del horario del local,
// /api/cliente/fila devuelve la lista vacía y acá no se muestra nada.
const REFRESCO_MS = 10_000;
// Cerrada solo se mira si hay algo que ofrecer (abrió el local, volvió la red).
const REVISION_MS = 60_000;

type Foto = { camara: number; url: string };

export function FilaEnVivo() {
  // null = recién abierta, esperando fotos nuevas: las direcciones firmadas
  // duran 60 s y las de antes de abrir pueden estar vencidas.
  const [fotos, setFotos] = useState<Foto[] | null>([]);
  const [abierta, setAbierta] = useState(false);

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

    cargar();
    const id = setInterval(cargar, abierta ? REFRESCO_MS : REVISION_MS);
    document.addEventListener("visibilitychange", cargar);
    return () => {
      cancelado = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", cargar);
    };
  }, [abierta]);

  if (!abierta && !fotos?.length) return null;

  const alternar = () => {
    if (!abierta) setFotos(null);
    setAbierta(!abierta);
  };

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <h3 style={{ margin: "0 0 10px" }}>¿Cómo está la fila ahora?</h3>
      {abierta && (
        <>
          {fotos?.length ? (
            <div style={{ display: "grid", gap: 10 }}>
              {fotos.map((f) => (
                // <img> y no next/image: la URL viene firmada y distinta cada
                // 10s, así que el optimizador de Next erraría el caché siempre
                // y cobraría una transformación por foto, para una imagen que
                // ya sale del CDN de Supabase en el tamaño que se muestra.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={f.camara}
                  src={f.url}
                  alt={`Cámara ${f.camara} del local en este momento`}
                  style={{ width: "100%", borderRadius: 8, display: "block", aspectRatio: "16 / 9", objectFit: "cover", background: "#00000033" }}
                />
              ))}
            </div>
          ) : (
            <p style={{ color: "var(--gray)", fontSize: 14, margin: 0 }}>{fotos ? "Sin imagen en este momento. Intenta en un rato." : "Cargando..."}</p>
          )}
          <p style={{ color: "var(--gray)", fontSize: 12.5, margin: "10px 0 12px" }}>
            Se actualiza cada 10 segundos mientras tengas esta pantalla abierta.
          </p>
        </>
      )}
      <button type="button" className="btn ghost" style={{ marginTop: 0 }} aria-expanded={abierta} onClick={alternar}>
        {abierta ? "Ocultar" : "Ver la fila en vivo"}
      </button>
    </div>
  );
}
