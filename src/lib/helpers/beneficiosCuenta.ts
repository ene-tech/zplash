import { fmtCaducidad } from "./fechas";
import { formatoPatente } from "./validadores";
import { PLANES, PLAN_X3, fmtCLP } from "./precios";
import type { OfertaPlan } from "./ofertasPlan";

// Lo que el cliente puede aprovechar hoy, para mostrarlo en Inicio de la app
// (pedido del dueño, 20-dic-2026). No decide nada: solo junta lo que ya trae
// /api/cliente/mi-cuenta, que es lo mismo que se cobra en Comprar.

export interface DescuentoPatente {
  codigo: string;
  beneficio: string;
  fechaCaducidad?: string;
  soloWeb?: boolean;
  soloPlanX3?: boolean;
  /** Solo rebaja el lavado único, no los planes (ver esCuponSoloLavado). */
  soloLavado?: boolean;
}

export interface Beneficio {
  clave: string;
  /** Va grande: "$3.000", "3x", "2". */
  valor: string;
  titulo: string;
  pie: string;
  patente?: string;
  /** Upgrade del lavado: lo que cuesta sumar esos lavados. Va con el número
   * grande, igual que en Comprar. */
  suma?: number;
  /** Es un descuento: va en el ticket de TicketDescuento. `enCompra`: en
   * qué precios de Comprar ya viene restado (ver ofertaConCupon; los packs no). */
  descuento?: { para: string; uso: string; enCompra?: string; hasta?: string; talon: string };
  /** Dónde se usa. Sin destino se usa solo en el local. */
  destino?: "comprar" | "tickets";
}

export const valorDescuento = (beneficio: string) => beneficio.replace(/ de descuento$/, "");
const hasta = (fecha: string) => `álido hasta el ${fmtCaducidad(fecha)} (incluido)`;
const enFullTunel = "de descuento en el Lavado Full Túnel";
const enPlanX3 = `de descuento en tu primer mes del ${PLAN_X3}`;

export function beneficiosDeLaCuenta({
  patentes,
  descuentos,
  ofertas,
  ticketsReactivacion,
  cupones,
}: {
  patentes: string[];
  descuentos: Record<string, DescuentoPatente | undefined>;
  ofertas: Record<string, OfertaPlan | undefined>;
  ticketsReactivacion: Record<string, boolean | undefined>;
  cupones: {
    codigo: string;
    estado: string;
    tipo: "vale" | "descuento";
    beneficio: string;
    fechaCaducidad: string;
    patente: string | null;
    loteId: string | null;
    anunciable: boolean;
  }[];
}): Beneficio[] {
  const lista: Beneficio[] = [];

  for (const patente of patentes) {
    const d = descuentos[patente];
    const o = ofertas[patente];
    // Lo que se compra online con el descuento ya restado (ver ofertaConCupon).
    // Uno solo para el lavado (rellamado) solo viene restado en el lavado único.
    const online = d?.soloLavado ? !!o?.contratacion : !!(o?.contratacion || o?.reactivacion || o?.pagoVencido || o?.renovacionAnticipada);
    // Con el plan al día, uno que solo sirve online no tiene dónde usarse hoy.
    // Uno para varias patentes es un solo descuento: se anuncia una vez.
    if (d && !lista.some((b) => b.clave === d.codigo) && (d.soloPlanX3 ? !!o?.contratacion : online || !d.soloWeb)) {
      const uso = d.soloPlanX3 || d.soloWeb ? "Solo comprando en la app" : online ? "En el local o en la app" : "En el local con tu patente";
      lista.push({
        clave: d.codigo,
        valor: valorDescuento(d.beneficio),
        titulo: d.soloPlanX3 ? enPlanX3 : enFullTunel,
        pie: d.fechaCaducidad ? `${uso}, v${hasta(d.fechaCaducidad)}` : uso,
        patente,
        destino: d.soloPlanX3 || online ? "comprar" : undefined,
        descuento: {
          para: d.soloPlanX3 ? `Primer mes del ${PLAN_X3}` : "Lavado Full Túnel",
          uso,
          enCompra: d.soloPlanX3
            ? `Ya restado en el ${PLAN_X3} de abajo`
            : d.soloLavado
              ? o?.contratacion
                ? "Ya restado en el lavado único"
                : undefined
              : o?.contratacion
              ? "Ya restado en los planes y el lavado único"
              : online
                ? "Ya restado en el precio de abajo"
                : undefined,
          hasta: d.fechaCaducidad,
          talon: formatoPatente(patente),
        },
      });
    }
    // Esos precios ya traen restado el descuento de arriba: que no espere otra rebaja.
    const incluido = d && !d.soloPlanX3 && !d.soloLavado ? ", con tu descuento incluido" : "";
    const promo = (clave: string, valor: string, titulo: string, pie: string) =>
      lista.push({ clave: `${clave}-${patente}`, valor, titulo, pie, patente, destino: "comprar" });

    const ra = o?.renovacionAnticipada;
    if (ra && ra.ahorro > 0) promo("renovar", fmtCLP(ra.ahorro), `de ahorro si renuevas hoy tu ${PLANES[0]}`, `Pagas ${fmtCLP(ra.pPromo)}${incluido}`);
    // pNormal en 0 = no hay precio con qué comparar.
    if (o?.reactivacion && (!o.reactivacion.pNormal || o.reactivacion.precio < o.reactivacion.pNormal || ticketsReactivacion[patente]))
      promo(
        "reactivar",
        fmtCLP(o.reactivacion.precio),
        `tu primer mes si reactivas tu ${PLANES[0]}`,
        `${ticketsReactivacion[patente] ? "Incluye 1 lavado Full Túnel gratis" : "Precio solo por ese mes"}${incluido}`
      );
    if (o?.pagoVencido && ticketsReactivacion[patente]) promo("pagar", "1", "lavado Full Túnel gratis al pagar tu plan", `Tu plan: ${fmtCLP(o.pagoVencido.precio)}${incluido}`);
    const suma = o?.upgradePack ?? o?.upgradeDescuento;
    if (suma)
      lista.push({
        clave: `sumar-${patente}`,
        valor: `${suma.tickets}x`,
        titulo: `Sumar ${suma.tickets} lavados Full Túnel`,
        pie: `Válidos hasta el ${fmtCaducidad(suma.vence)} (incluido)`,
        patente,
        suma: suma.precio,
        destino: "comprar",
      });
  }

  const anunciados = new Set(lista.map((b) => b.clave));
  // Los packs para repartir (loteId) no son un beneficio: los compró y los
  // administra en Tickets y Descuentos.
  const disponibles = cupones.filter((c) => c.estado === "Disponible" && c.anunciable && !c.loteId);
  for (const c of disponibles)
    if (c.tipo === "descuento" && !anunciados.has(c.codigo) && !Object.values(descuentos).some((d) => d?.codigo === c.codigo))
      lista.push({
        clave: c.codigo,
        valor: valorDescuento(c.beneficio),
        titulo: enFullTunel,
        pie: `Código ${c.codigo}, v${hasta(c.fechaCaducidad)}`,
        patente: c.patente ?? undefined,
        destino: "tickets",
        descuento: { para: "Lavado Full Túnel", uso: "Di el código al pagar en el local", hasta: c.fechaCaducidad, talon: c.codigo },
      });
  const lavados = disponibles.filter((c) => c.tipo === "vale").length;
  if (lavados)
    lista.push({
      clave: "lavados",
      valor: String(lavados),
      titulo: lavados === 1 ? "lavado listo para usar" : "lavados listos para usar",
      pie: "En Tickets y Descuentos",
      destino: "tickets",
    });
  return lista;
}
