import { hhmmDeMinutos, textoDuracion, type JornadaWeb } from "@/lib/agendaWeb";

/** El día de apertura a cierre en una barra: lo ocupado rayado y, al elegir la
 * hora, el bloque completo que toma el trabajo (no solo cuándo empieza). */
export default function BloqueDelDia({ jornada, inicio, duracion }: { jornada: JornadaWeb; inicio: number | null; duracion: number }) {
  const { abre, cierra, ocupado } = jornada;
  const pct = (min: number) => ((min - abre) / (cierra - abre)) * 100;
  const tramo = (ini: number, fin: number) => ({
    position: "absolute" as const,
    top: 0,
    bottom: 0,
    left: `${pct(ini)}%`,
    width: `${pct(fin) - pct(ini)}%`,
  });
  // Cada 2 horas: en el celular no caben más.
  const marcas: number[] = [];
  for (let t = Math.ceil(abre / 60) * 60; t <= cierra; t += 120) marcas.push(t);

  return (
    <div style={{ marginTop: 16 }}>
      <p aria-live="polite" style={{ margin: "0 0 8px", fontSize: 14 }}>
        {inicio === null ? (
          "Así está el día:"
        ) : (
          <>
            Traes el auto a las <strong>{hhmmDeMinutos(inicio)}</strong> y está listo cerca de las{" "}
            <strong>{hhmmDeMinutos(inicio + duracion)}</strong>.
          </>
        )}
      </p>
      <div aria-hidden="true">
        <div
          style={{ position: "relative", height: 48, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg)", overflow: "hidden" }}
        >
          {marcas.map((t) => (
            <div key={t} style={{ position: "absolute", top: 0, bottom: 0, left: `${pct(t)}%`, borderLeft: "1px solid var(--border)" }} />
          ))}
          {ocupado.map(([ini, fin]) => (
            <div
              key={ini}
              style={{
                ...tramo(ini, fin),
                background:
                  "repeating-linear-gradient(45deg, color-mix(in srgb, var(--gray) 45%, transparent) 0 4px, color-mix(in srgb, var(--gray) 15%, transparent) 4px 9px)",
              }}
            />
          ))}
          {inicio !== null && (
            <div
              style={{
                ...tramo(inicio, inicio + duracion),
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 8,
                background: "var(--gold-relleno)",
                color: "var(--primary-foreground)",
                fontSize: 12,
                fontWeight: 700,
                lineHeight: 1.2,
                textAlign: "center",
                transition: "left 0.2s, width 0.2s",
              }}
            >
              {textoDuracion(duracion)}
            </div>
          )}
        </div>
        <div style={{ position: "relative", height: 18, marginTop: 4, fontSize: 11.5, color: "var(--gray)" }}>
          {marcas.map((t) => (
            <span
              key={t}
              style={{
                position: "absolute",
                left: `${pct(t)}%`,
                transform: t === abre ? undefined : `translateX(${t === cierra ? "-100%" : "-50%"})`,
              }}
            >
              {hhmmDeMinutos(t)}
            </span>
          ))}
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 6, fontSize: 12, color: "var(--gray)" }}>
          <Leyenda color="var(--gold-relleno)" texto="Tu hora" />
          <Leyenda color="color-mix(in srgb, var(--gray) 40%, transparent)" texto="No disponible" />
          <Leyenda color="var(--bg)" texto="Libre" />
        </div>
      </div>
    </div>
  );
}

function Leyenda({ color, texto }: { color: string; texto: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span style={{ width: 12, height: 12, borderRadius: 3, border: "1px solid var(--border)", background: color }} />
      {texto}
    </span>
  );
}
