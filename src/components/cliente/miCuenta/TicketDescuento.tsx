import { NumeroLavados } from "@/components/cliente/planVisual";
import { AdmitOneTicket } from "@/components/ui/admit-one-ticket";
import { fmtCaducidad } from "@/lib/helpers";
import { cn } from "@/lib/utils";

/** Un descuento, siempre con la misma forma de ticket (regla del dueño,
 * 20-dic-2026): cuánto, en qué, dónde se usa y hasta cuándo. El monto va con
 * los números grandes de la portada. */
export function TicketDescuento({
  valor,
  para,
  uso,
  hasta,
  talon,
}: {
  /** "$3.000", "10%". */
  valor: string;
  /** "Lavado Full Túnel", "Primer mes del Plan X3"... */
  para: string;
  uso: string;
  hasta?: string;
  /** La patente, o el código si hay que decirlo. */
  talon: string;
}) {
  return (
    <AdmitOneTicket
      talon={talon}
      marcaAgua={<NumeroLavados lavados={valor.replace("$", "")} className="m-0 text-[42px] text-inherit [text-shadow:none]!" />}
    >
      <span className="text-[15px] leading-tight font-bold">{para}</span>
      <span className="my-2.5 flex items-center gap-3 max-[370px]:gap-1.5">
        <span className="sr-only">{valor}</span>
        <NumeroLavados
          lavados={valor}
          className={cn("m-0", valor.length > 6 ? "text-[32px] max-[370px]:text-[27px]" : "text-[39px] max-[370px]:text-[33px]")}
        />
        <span className="text-[13px] leading-[1.1] font-bold max-[370px]:text-[11px]">
          de
          <br />
          descuento
        </span>
      </span>
      <span className="text-[12px] leading-[1.35] font-semibold">
        {uso}
        {hasta && <span className="block">Válido hasta el {fmtCaducidad(hasta)} (incluido)</span>}
      </span>
    </AdmitOneTicket>
  );
}
