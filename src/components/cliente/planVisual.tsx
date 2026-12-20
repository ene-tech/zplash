import { Russo_One } from "next/font/google";
import { cn } from "@/lib/utils";

// Piezas gráficas que comparten la landing de un plan (PlanLanding) y su
// checkout (pagarForm/ContratarPlan), para que pasar de una a otra se sienta
// como la misma página.

// Número grande de lavados, igual que en las tarjetas de la portada (PreciosLavados)
const russo = Russo_One({ weight: "400", subsets: ["latin"], display: "swap" });

// Fondo: Jimny embarrado frente al arco ZPlash (generada con Gemini a partir
// del Jimny real del video "PARA QUE" y la foto del túnel), oscurecida para que
// la tarjeta se lea. En celular se corre a la derecha para que se vea el auto y
// no solo el túnel. Va dentro de un contenedor relative overflow-hidden.
export function FondoPlan() {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-[position:85%_center] md:bg-center"
        style={{ backgroundImage: "url(/planes/banner-auto-sucio.webp)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-neutral-950/80 via-neutral-950/55 to-neutral-950/85"
      />
      {/* Foco de luz dorado detrás de la tarjeta */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/4 left-1/2 h-[90vmin] w-[90vmin] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,199,44,0.25),transparent_55%)] blur-[30px]"
      />
    </>
  );
}

export function NumeroLavados({ lavados, className }: { lavados: number | string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        russo.className,
        "relative z-10 -mt-16 -ml-1 inline-block shrink-0 -skew-x-12 text-[120px] leading-[0.8] text-neutral-950 select-none",
        className,
      )}
      style={{ textShadow: "-4px 3px 0 #FFC72C" }}
    >
      {lavados}
    </span>
  );
}
