import { AdmitOneTicket } from "@/components/ui/admit-one-ticket";
import { fmtCaducidad } from "@/lib/helpers";

/** Un descuento, siempre con la misma forma de ticket (regla del dueño,
 * 20-dic-2026): cuánto, en qué, dónde se usa y hasta cuándo. */
export function TicketDescuento({
  valor,
  para,
  origen,
  uso,
  hasta,
  talon,
}: {
  /** "$3.000", "10%". */
  valor: string;
  /** "Lavado Full Túnel", "Plan X3"... */
  para?: string;
  /** En vez de `para`, para los que no son del lavado: de dónde viene. */
  origen?: string;
  uso: string;
  hasta?: string;
  /** La patente, o el código si hay que decirlo. */
  talon: string;
}) {
  return (
    <AdmitOneTicket
      encabezado={para ? ["Tu descuento en", para] : ["Tu descuento", ...(origen ? [origen] : [])]}
      titulo={[valor, "de descuento"]}
      pie={[uso, ...(hasta ? [`Válido hasta el ${fmtCaducidad(hasta)} (incluido)`] : [])]}
      talon={talon}
      marcaAgua={valor.replace("$", "")}
    />
  );
}
