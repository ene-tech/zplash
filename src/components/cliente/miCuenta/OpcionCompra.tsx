import type { ReactNode } from "react";
import { NumeroLavados } from "@/components/cliente/planVisual";
import { fmtCLP } from "@/lib/helpers";

/** Renglón de compra: qué es a la izquierda y cuánto cuesta a la derecha. Con
 * `numero` (solo en la app, pedido del dueño 20-dic-2026) lleva el número grande
 * de las tarjetas de la portada, saliéndose por arriba, en una tarjeta clara
 * como las de la web. */
export function OpcionCompra({
  numero,
  titulo,
  sub,
  precio,
  antes,
  nota,
  plan,
  onClick,
  disabled,
}: {
  /** Texto ("10+" si es un mínimo, "3x" si se suman): va más chico porque ocupa más ancho. */
  numero?: number | string;
  titulo: string;
  sub: ReactNode;
  precio: string;
  /** Precio normal, tachado. */
  antes?: number;
  nota?: string;
  /** Destacada en dorado. */
  plan?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  // Con el número grande al lado, el título no lo repite ("4 lavados..." → "Lavados...").
  const corto = numero != null && titulo.startsWith(numero + " ") ? titulo.slice(String(numero).length + 1) : null;
  const clases = ["opcion-compra", plan && "opcion-compra--plan", numero != null && "opcion-compra--numero tarjeta-clara"];
  return (
    <button type="button" className={clases.filter(Boolean).join(" ")} onClick={onClick} disabled={disabled}>
      {numero != null && (
        <NumeroLavados
          lavados={numero}
          className={
            typeof numero === "string"
              ? "-mt-[26px] ml-0 self-start text-[56px] leading-[0.8] tracking-tighter max-[370px]:text-[46px]"
              : "-mt-[30px] ml-0 self-start text-[76px] leading-[0.8] max-[370px]:text-[60px]"
          }
        />
      )}
      <span className="oc-texto">
        <span className="oc-titulo">
          {corto ? (
            <>
              <span aria-hidden="true">{corto.charAt(0).toUpperCase() + corto.slice(1)}</span>
              <span className="sr-only">{titulo}</span>
            </>
          ) : (
            titulo
          )}
        </span>
        <span className="oc-sub">{sub}</span>
      </span>
      <span className="oc-precio">
        {antes != null && <s>{fmtCLP(antes)}</s>}
        {precio}
        {nota && <small>{nota}</small>}
      </span>
    </button>
  );
}
