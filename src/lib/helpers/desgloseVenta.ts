import type { Cupon, Venta } from "@/types";

/** Desglose de lo que pagó una venta: precio de lista, descuento y total.
 *
 * `venta.precio` ya viene con el descuento restado (es lo que entró a caja),
 * así que el precio de lista se reconstruye sumando el descuento del cupón que
 * quedó anotado en `cuponCodigo`. Se reconstruye en vez de leer la lista de
 * precios de hoy porque los precios cambian: lo que importa es el de ese día.
 *
 * Si la venta no tiene cupón, o el cupón no está entre los cargados, o es un
 * vale (lavado gratis, no un monto), descuento queda en 0 y `cuponSinMonto`
 * avisa que hubo código pero no se pudo cuantificar. */
export type DesgloseVenta = {
  precioLista: number;
  descuento: number;
  total: number;
  cuponCodigo?: string;
  cuponNombre?: string;
  cuponSinMonto: boolean;
  /** Por qué se dio el descuento, cuando la venta tiene un cupón. */
  motivo?: string;
};

type CuponParaDesglose = Pick<Cupon, "tipo" | "valor" | "esPorcentaje" | "nombreLote" | "creadoPor">;

const DIAS_SMS_SIN_VISITA = new Set(["18", "30", "45", "65", "90"]);

/** Glosa corta del descuento, para el historial y la ficha.
 *
 * Sale de `creadoPor` y, en dos lotes conocidos, de `nombreLote`. Nunca del
 * nombre del cliente: en los cupones que arma Administración o Gerencia a
 * mano, `nombreLote` suele ser el nombre de la persona. Si no hay una regla
 * conocida, se muestra el código y nada más. */
export function motivoDescuento(cupon: Pick<Cupon, "creadoPor" | "nombreLote" | "tipo"> & { codigo: string }): string {
  const creadoPor = cupon.creadoPor?.trim() || "";
  const lote = cupon.nombreLote?.trim() || "";

  const smsSinVisita = /^regla-whatsapp:sms-sin-visita-(\d+)$/.exec(creadoPor);
  if (smsSinVisita && DIAS_SMS_SIN_VISITA.has(smsSinVisita[1])) {
    return `Vuelve, sin visitas (SMS automático, ${smsSinVisita[1]} días)`;
  }
  // El motor guarda `regla-whatsapp:${id de la regla}`. El id del correo de
  // 45 días también puede llegar sin ese prefijo.
  if (creadoPor === "correo-sin-visita-45" || creadoPor === "regla-whatsapp:correo-sin-visita-45") {
    return "Vuelve, sin visitas (correo automático, 45 días)";
  }
  if (creadoPor === "regla-whatsapp:sms-proxima-visita") return "Próxima visita (después de un lavado)";
  if (creadoPor === "regla-whatsapp:sms-regla-referidos-plan-mes" || creadoPor === "referidos-cron") return "Referido";
  if (creadoPor.startsWith("campana-")) return `Campaña: ${lote}`;
  // Antes de mirar el lote: en estos perfiles el lote es el nombre del cliente.
  if (creadoPor === "Administrador") return "Cupón manual de Administración";
  // Desde dic-2026 el descuento manual lleva el motivo: "Administrador · motivo".
  if (creadoPor.startsWith("Administrador · ")) {
    return `Cupón manual de Administración: ${creadoPor.slice("Administrador · ".length)}`;
  }
  if (creadoPor === "Gerencia" || creadoPor.startsWith("Gerencia (")) return "Cupón manual de Gerencia";
  if (creadoPor === "landing-web") return "Descuento web (landing)";
  if (creadoPor === "whatsapp-bot") return "Bot de WhatsApp";
  if (creadoPor === "Instagram") return "Seguidor de Instagram";
  if (lote === "Vuelve - sin visitas") return "Vuelve, sin visitas";
  if (lote === "Próxima visita") return "Próxima visita (después de un lavado)";

  return `Cupón ${cupon.codigo}`;
}

export function desgloseVenta(
  venta: Pick<Venta, "precio" | "cuponCodigo">,
  cuponesPorCodigo: Map<string, CuponParaDesglose>
): DesgloseVenta {
  const total = venta.precio || 0;
  const codigo = venta.cuponCodigo?.trim() || undefined;
  if (!codigo) return { precioLista: total, descuento: 0, total, cuponSinMonto: false };

  const cupon = cuponesPorCodigo.get(codigo.toUpperCase());
  const conMotivo = (parcial: Omit<DesgloseVenta, "motivo" | "cuponCodigo" | "cuponNombre">): DesgloseVenta => ({
    ...parcial,
    cuponCodigo: codigo,
    cuponNombre: cupon?.nombreLote,
    motivo: cupon ? motivoDescuento({ ...cupon, codigo }) : `Cupón ${codigo}`,
  });

  if (!cupon || cupon.tipo !== "descuento" || !(cupon.valor > 0)) {
    return conMotivo({ precioLista: total, descuento: 0, total, cuponSinMonto: true });
  }

  let descuento: number;
  if (cupon.esPorcentaje) {
    // total = lista × (1 − %): se despeja la lista. Con 100% no hay cómo.
    if (cupon.valor >= 100) {
      return conMotivo({ precioLista: total, descuento: 0, total, cuponSinMonto: true });
    }
    const lista = Math.round(total / (1 - cupon.valor / 100));
    descuento = lista - total;
  } else {
    descuento = cupon.valor;
  }
  return conMotivo({ precioLista: total + descuento, descuento, total, cuponSinMonto: false });
}

/** Índice código → cupón para no recorrer la lista entera por cada fila. */
export function indexarCuponesPorCodigo<T extends Pick<Cupon, "codigo">>(cupones: T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const c of cupones) if (c.codigo) m.set(c.codigo.trim().toUpperCase(), c);
  return m;
}
