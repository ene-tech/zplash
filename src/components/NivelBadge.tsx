import type { NivelId } from "@/lib/helpers/niveles";

// Fondo sólido con texto blanco: se lee igual en el portal (tema claro) y en
// el mesón (oscuro). Tonos oscurecidos para que el blanco pase contraste AA.
export const COLOR_NIVEL: Record<NivelId, string> = {
  bronce: "#8a4f22",
  plata: "#5f6873",
  oro: "#8f6a00",
  platino: "#3f6e8c",
  rubi: "#a3123a",
};

export default function NivelBadge({ id, nombre, chico }: { id: NivelId; nombre: string; chico?: boolean }) {
  return (
    <span
      style={{
        background: COLOR_NIVEL[id],
        color: "#fff",
        borderRadius: 999,
        padding: chico ? "2px 9px" : "4px 12px",
        fontSize: chico ? 12 : 13,
        fontWeight: 700,
        letterSpacing: 0.3,
        whiteSpace: "nowrap",
      }}
    >
      {nombre}
    </span>
  );
}
