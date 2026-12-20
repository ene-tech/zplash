"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, Droplets, RefreshCw, Ticket, Wind } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import { Russo_One } from "next/font/google";
import { cn } from "@/lib/utils";
import * as PricingCard from "@/components/ui/pricing-card";
import { PASES_INCLUIDOS_X3, fmtCLP } from "@/lib/helpers";
import type { PreciosPublicos } from "@/components/cliente/types";
import { INCLUYE_LAVADO } from "./EscaleraTickets";
import { FormularioCompraTickets } from "./FormularioCompraTickets";
import { ConsultaTickets } from "./ConsultaTickets";

// Números grandes de la tarjeta en celular (cuántos lavados trae): gruesos,
// cuadrados y en cursiva con sombra dorada, al estilo del logo.
const russo = Russo_One({ weight: "400", subsets: ["latin"], display: "swap" });

// Precios de la sección Lavados de la landing, con el diseño de "pricing"
// (21st.dev, @uilayout.contact) en dorado Zplash: tarjetas con la destacada en
// borde y fondo dorado, botón con degradé y lista con check en círculo.
// Tres grupos en orden de prioridad: lavado único y promociones, planes
// mensuales y venta empresa. Precios siempre desde la base (getPreciosPublicos);
// un pack o plan en $0 está apagado y no se muestra.
// /tickets sigue usando EscaleraTickets y /pack-tickets la TicketsCard.

type Tarjeta = {
  clave: string;
  nombre: string;
  descripcion: string;
  precio: number;
  sufijo: string;
  // Línea bajo el precio ("$7.995 por lavado") y el ahorro, en verde
  detalle?: string;
  ahorro?: number;
  // Vencimiento de los tickets ("Vencen 1 mes después de la compra")
  vence?: string;
  etiqueta?: string;
  destacada?: boolean;
  // Cuántos lavados trae ("4", "10+"): va grande, saliéndose de la tarjeta
  numero?: number | string;
  // Sin botón, la tarjeta muestra lo que se le pase como children (Pack 10/+)
  boton?: { texto: string; href: string };
  incluyeTitulo: string;
  incluye: string[];
};

// Entrada suave al aparecer en pantalla: sin desenfoque, que pesa en celulares lentos
const aparecer = (i: number) => ({
  initial: { opacity: 0, y: 16 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { duration: 0.45, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] as const },
});

const claseBoton = (destacada?: boolean) =>
  cn(
    "block w-full rounded-xl p-3.5 text-center text-lg font-semibold no-underline transition-transform active:scale-[0.98]",
    destacada
      ? "border border-[#E5AE00] bg-gradient-to-t from-[#F5B400] to-[#FFC72C] text-neutral-900 shadow-lg shadow-[#FFC72C]/50"
      : "border border-neutral-700 bg-gradient-to-t from-neutral-900 to-neutral-600 text-white shadow-lg shadow-neutral-900/30",
  );

// Ícono de la tarjeta que no tiene número (Zona Aspirado)
function IconoTarjeta({ clave }: { clave: string }) {
  const props = { className: "text-[#B58500]", "aria-hidden": true } as const;
  if (clave === "lavado_unico") return <Droplets {...props} />;
  if (clave.startsWith("plan_")) return <RefreshCw {...props} />;
  if (clave === "zona_aspirado") return <Wind {...props} />;
  return <Ticket {...props} />;
}

// Tarjeta de precio de ui/pricing-card (21st.dev), en celular y escritorio:
// número grande de lavados a la izquierda, nombre, etiqueta, precio (tachado el normal si es promo) y botón; abajo
// la descripción y lo que incluye.
function TarjetaPrecioCard({ t, children }: { t: Tarjeta; children?: ReactNode }) {
  const original = t.ahorro && t.ahorro > 0 ? t.precio + t.ahorro : null;
  // Con el número grande al lado, el nombre no lo repite ("4 Tickets de Lavado" → "Tickets de Lavado")
  const nombreCorto = typeof t.numero === "number" ? t.nombre.replace(new RegExp(`^${t.numero} `), "") : t.nombre;
  return (
    <PricingCard.Card className={cn("h-full max-w-none", t.destacada && "border-[#E5AE00] ring-2 ring-[#FFC72C]")}>
      <PricingCard.Header className={t.destacada ? "bg-[#FFF8E1]" : undefined}>
        <PricingCard.Plan className="mb-6 items-start justify-start gap-3">
          {/* El número grande va a la izquierda del nombre, en lugar del ícono,
              y se sale por arriba de la tarjeta */}
          {t.numero != null && (
            <span
              aria-hidden="true"
              className={cn(
                russo.className,
                "relative z-10 -mt-16 -ml-1 inline-block shrink-0 -skew-x-12 text-neutral-950 select-none",
                // "10+" ocupa el triple de ancho: más chico y apretado para que quepa el nombre
                String(t.numero).length > 1 ? "text-[84px] tracking-tighter" : "text-[120px]",
                // Después del tamaño: cn() borra un leading puesto antes de un text-[...]
                "leading-[0.8]",
              )}
              style={{ textShadow: "-4px 3px 0 #FFC72C" }}
            >
              {t.numero}
            </span>
          )}
          <div className="flex min-w-0 flex-col items-start gap-2">
            <PricingCard.PlanName>
              {t.numero == null && <IconoTarjeta clave={t.clave} />}
              {/* El número grande es aria-hidden: el lector de pantalla oye el nombre completo */}
              <h3 className="m-0 text-base font-semibold text-neutral-900">
                <span aria-hidden="true">{nombreCorto}</span>
                <span className="sr-only">{typeof t.numero === "string" ? `${t.numero} ${t.nombre}` : t.nombre}</span>
              </h3>
            </PricingCard.PlanName>
          </div>
        </PricingCard.Plan>
        {/* La etiqueta va en su propia línea, con todo el ancho de la tarjeta, para no partirse */}
        {t.etiqueta && (
          <PricingCard.Badge className="relative -mt-3 mb-4 inline-block max-w-full border-[#E5AE00] bg-[#FFC72C] font-semibold whitespace-nowrap text-neutral-900">
            {t.etiqueta}
          </PricingCard.Badge>
        )}
        <PricingCard.Price className="mb-1 flex-wrap gap-x-1.5 gap-y-0">
          <PricingCard.MainPrice className="text-neutral-900">{fmtCLP(t.precio)}</PricingCard.MainPrice>
          <PricingCard.Period>{t.sufijo}</PricingCard.Period>
          {original && <PricingCard.OriginalPrice>{fmtCLP(original)}</PricingCard.OriginalPrice>}
        </PricingCard.Price>
        {(t.detalle || original) && (
          <p className="m-0 text-[13px]">
            {t.detalle && <span className="font-semibold text-[#8A6500]">{t.detalle}</span>}
            {t.detalle && original ? " · " : null}
            {original && <span className="font-semibold text-[var(--green)]">Ahorras {fmtCLP(t.ahorro!)}</span>}
          </p>
        )}
        {t.vence && <p className="m-0 mt-0.5 text-[13px] text-neutral-600">{t.vence}</p>}
        {t.boton && (
          <Link href={t.boton.href} className={cn(claseBoton(t.destacada), "relative mt-4")}>
            {t.boton.texto}
          </Link>
        )}
        {children}
      </PricingCard.Header>
      <PricingCard.Body className="space-y-4 pt-0">
        <PricingCard.Description className="m-0 text-sm text-neutral-600">{t.descripcion}</PricingCard.Description>
        <PricingCard.Separator>{t.incluyeTitulo}</PricingCard.Separator>
        <PricingCard.List className="m-0 list-none p-0">
          {t.incluye.map((x) => (
            <PricingCard.ListItem key={x} className="text-neutral-600">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#B58500]" aria-hidden="true" />
              <span>{x}</span>
            </PricingCard.ListItem>
          ))}
        </PricingCard.List>
      </PricingCard.Body>
    </PricingCard.Card>
  );
}

// Tarjeta con su animación de entrada
function TarjetaPrecio({ t, i }: { t: Tarjeta; i: number }) {
  return (
    <motion.div {...aparecer(i)} className="min-w-0 md:h-full">
      <TarjetaPrecioCard t={t} />
    </motion.div>
  );
}

function Grilla({ tarjetas, columnas }: { tarjetas: Tarjeta[]; columnas: 2 | 3 }) {
  return (
    <div className="mb-6 px-3 pt-10 md:px-0">
      <div className={cn("grid gap-y-14 md:gap-x-4", columnas === 3 ? "md:grid-cols-3" : "md:grid-cols-2")}>
        {tarjetas.map((t, i) => (
          <TarjetaPrecio key={t.clave} t={t} i={i} />
        ))}
      </div>
    </div>
  );
}

// 30 días se lee "1 mes"; otra vigencia, en días
const textoVence = (dias: number) => `Vencen ${dias === 30 ? "1 mes" : `${dias} días`} después de la compra`;

export function TarjetasUnicoYPromos({ precios }: { precios: PreciosPublicos }) {
  const unitario = precios.lavadoUnico.precio;
  const p2 = precios.promo2Lavados;
  const p4 = precios.promo5Lavados;
  const tarjetas: Tarjeta[] = [
    {
      clave: "lavado_unico",
      nombre: "Lavado Exterior Full + Uso Ilimitado zona Aspirado Autoservicio",
      descripcion: "Lavado exterior para cualquier tipo de vehículo (Estándar) y aspirado autoservicio sin límite.",
      precio: unitario,
      sufijo: "pago único",
      numero: 1,
      boton: { texto: "Comprar", href: "/pagar?item=lavado_unico" },
      incluyeTitulo: "Incluye",
      incluye: ["Sin reserva de hora", ...INCLUYE_LAVADO],
    },
    {
      clave: "promo_2_lavados",
      nombre: `${p2.lavados} Tickets de Lavado Exterior Full + Uso Ilimitado zona Aspirado Autoservicio`,
      descripcion: `${p2.lavados} lavados Full Tunnel para tu auto, a usar dentro de ${p2.vigenciaDias} días.`,
      precio: p2.precio,
      sufijo: "pago único",
      detalle: `${fmtCLP(Math.round(p2.precio / p2.lavados))} por lavado`,
      ahorro: unitario * p2.lavados - p2.precio,
      vence: textoVence(p2.vigenciaDias),
      numero: p2.lavados,
      boton: { texto: "Comprar", href: "/pagar?item=promo_2_lavados" },
      incluyeTitulo: "Cada lavado incluye",
      incluye: [`Válidos ${p2.vigenciaDias} días desde la compra`, "Uso en 1 patente", ...INCLUYE_LAVADO],
    },
    {
      clave: "promo_5_lavados",
      nombre: `${p4.lavados} Tickets de Lavado Exterior Full + Uso Ilimitado zona Aspirado Autoservicio`,
      descripcion: `${p4.lavados} lavados Full Tunnel para tu auto, a usar dentro de ${p4.vigenciaDias} días. Pagas una vez: sin plan ni renovación.`,
      precio: p4.precio,
      sufijo: "pago único",
      detalle: `${fmtCLP(Math.round(p4.precio / p4.lavados))} por lavado`,
      ahorro: unitario * p4.lavados - p4.precio,
      vence: textoVence(p4.vigenciaDias),
      numero: p4.lavados,
      etiqueta: "TOP #2 EN VENTAS",
      destacada: true,
      boton: { texto: "Comprar", href: "/pagar?item=promo_5_lavados" },
      incluyeTitulo: "Cada lavado incluye",
      incluye: [`Válidos ${p4.vigenciaDias} días desde la compra`, "Uso en 1 patente", ...INCLUYE_LAVADO],
    },
  ]
    // Se muestran 4, 1 y 2: el de 4 tickets primero (el que más se vende)
    .sort((a, b) => Number(b.clave === "promo_5_lavados") - Number(a.clave === "promo_5_lavados"))
    .filter((t) => t.precio > 0);

  return (
    <MotionConfig reducedMotion="user">
      <Grilla tarjetas={tarjetas} columnas={3} />
    </MotionConfig>
  );
}

export function TarjetasPlanes({ precios }: { precios: PreciosPublicos }) {
  // El X5 primero (el más vendido), después el X3
  const tarjetas: Tarjeta[] = [
    {
      clave: "plan_x5",
      nombre: "Plan X5",
      descripcion: "5 Tickets de Lavado Exterior Full + Uso Ilimitado zona Aspirado Autoservicio con cada lavado",
      precio: precios.planOneclick.precio,
      sufijo: "/ mes",
      detalle: `5 lavados al mes · ${fmtCLP(Math.round(precios.planOneclick.precio / 5))} c/u`,
      etiqueta: "TOP#1 - IMPOSIBLE MÁS BARATO!",
      destacada: true,
      numero: 5,
      boton: { texto: "Activar Plan", href: "/servicios/plan-mensual" },
      incluyeTitulo: "Incluye",
      incluye: [
        "Agrega Lavados extras si te faltan por solo $3.990",
        "5 lavados Full Tunnel al mes",
        "Renovación automática con tu tarjeta",
        "Puedes terminar el servicio cuando quieras.",
        "Aspirado autoservicio sin límite",
      ],
    },
    {
      clave: "plan_x3",
      nombre: "Plan X3",
      descripcion: `${PASES_INCLUIDOS_X3} Tickets de Lavado Exterior Full + Uso Ilimitado zona Aspirado Autoservicio con cada lavado`,
      precio: precios.planX3Oneclick.precio,
      sufijo: "/ mes",
      detalle: `${PASES_INCLUIDOS_X3} lavados al mes · ${fmtCLP(Math.round(precios.planX3Oneclick.precio / PASES_INCLUIDOS_X3))} c/u`,
      numero: PASES_INCLUIDOS_X3,
      boton: { texto: "Activar Plan", href: "/servicios/plan-x3" },
      incluyeTitulo: "Incluye",
      incluye: [
        `${PASES_INCLUIDOS_X3} lavados Full Tunnel al mes`,
        "Renovación automática con tu tarjeta",
        "Puedes terminar el servicio cuando quieras.",
        "Aspirado autoservicio sin límite",
      ],
    },
  ].filter((t) => t.precio > 0);

  return (
    <MotionConfig reducedMotion="user">
      <Grilla tarjetas={tarjetas} columnas={2} />
    </MotionConfig>
  );
}

// Otras opciones: la Zona Aspirado Autoservicio sola, mismo diseño.
export function TarjetaAspirado({ precios }: { precios: PreciosPublicos | null }) {
  if (!precios || precios.zonaAspirado.precio <= 0) return null;
  const t: Tarjeta = {
    clave: "zona_aspirado",
    nombre: "Uso Ilimitado Aspiradora Autoservicio",
    descripcion:
      "Uso único de estación de aspirado autoservicio para el interior de tu auto, cuando no necesitas lavar el exterior.",
    precio: precios.zonaAspirado.precio,
    sufijo: "por uso",
    boton: { texto: "Comprar", href: "/servicios/zona-aspirado" },
    incluyeTitulo: "Incluye",
    incluye: [
      "Sin límite de tiempo por uso",
      "Maquinas limpia pisos de goma automáticas",
      "Zona de Aspirado Techada",
      "Pistola de Aire a Presión para detallar  interior.",
    ],
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className="mb-6 grid gap-4 px-3 md:grid-cols-3 md:px-0">
        <TarjetaPrecio t={t} i={0} />
      </div>
    </MotionConfig>
  );
}

// Venta empresa: misma tarjeta que el resto, con "10+" grande. Comprar abre el
// mismo formulario de siempre (FormularioCompraTickets) y la consulta de tickets.
/** `enApp`: sin el enlace a /pack-tickets, que en la app saca de Mi Cuenta. */
export function TarjetaEmpresa({ precios, enApp }: { precios: PreciosPublicos | null; enApp?: boolean }) {
  const [compraAbierta, setCompraAbierta] = useState(false);
  const [consultaAbierta, setConsultaAbierta] = useState(false);
  const tickets = precios?.tickets;
  if (!tickets) return null;

  const t: Tarjeta = {
    clave: "pack_tickets",
    nombre: "Pack de Tickets ABIERTOS",
    descripcion:
      "Tickets de lavado prepagados para tu flota, tu familia o tu día a día. Cómpralos por adelantado y úsalos cuando quieras en el auto que quieras.",
    precio: tickets.precioBase,
    sufijo: `${tickets.cantidadMinima} tickets`,
    detalle: `${fmtCLP(tickets.precioUnitario)} por lavado`,
    etiqueta: "Control absoluto desde la APP",
    numero: `${tickets.cantidadMinima}+`,
    incluyeTitulo: "Incluye",
    incluye: [
      "Abierto a cualquier patente",
      "Gestiona su uso desde la APP",
      "Recibe informe de uso",
      `Válido ${tickets.vigenciaDias} días desde la compra`,
      `Agrega los que quieras desde ${tickets.cantidadMinima}`,
      "Boleta o factura, IVA incluido",
    ],
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="mb-6 grid gap-4 px-3 pt-10 md:grid-cols-2 md:px-0">
        <motion.div {...aparecer(0)} className="min-w-0">
          <TarjetaPrecioCard t={t}>
            <button type="button" className={cn(claseBoton(false), "relative mt-4")} onClick={() => setCompraAbierta((v) => !v)}>
              {compraAbierta ? "Cerrar" : "Comprar"}
            </button>
            {compraAbierta && (
              <FormularioCompraTickets
                cantidadMinima={tickets.cantidadMinima}
                cantidadMaxima={tickets.cantidadMaxima}
                precioUnitario={tickets.precioUnitario}
              />
            )}
            <button
              type="button"
              className="relative mt-3 w-full rounded-xl border border-neutral-200 bg-white p-3 text-sm font-semibold text-neutral-900 shadow-sm"
              onClick={() => setConsultaAbierta((v) => !v)}
            >
              {consultaAbierta ? "Ocultar" : "¿Ya compraste? Consulta tus tickets"}
            </button>
            {consultaAbierta && (
              <div className="relative mt-3">
                <ConsultaTickets />
              </div>
            )}
            {!enApp && (
              <Link href="/pack-tickets" className="relative mt-3 block text-center text-sm font-semibold text-[#8A6500]">
                Ver detalles del pack
              </Link>
            )}
          </TarjetaPrecioCard>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
