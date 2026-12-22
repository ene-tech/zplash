// Categoría del cliente en el programa de rewards: la plata que gastó en los
// últimos 90 días móviles, en hora de Chile, sumando todas las patentes de su
// cuenta (correo).
//
// Historia: hasta el 19-dic-2026 era por gasto (Plata $10.000, Oro $20.000,
// VIP $40.000); ese día el dueño la pasó a pasadas (Bronce hasta 4, Plata 5-9,
// Oro 10-15, VIP 16+) y el 22-dic-2026 la volvió a gasto con los mismos cortes,
// cada lavado a $10.000: Plata desde $50.000, Oro desde $100.000 y VIP desde
// $160.000. Con las ventas de ese día quedaban ~4.160 cuentas en Bronce, 319 en
// Plata, 9 en Oro y 8 en VIP (antes del piso de Plata).
//
// Qué suma (ver cuentaParaNivel): todo lo de lavado — lavado único del mesón y
// de la web, packs, promos, VIP, upgrades, chasis y cuotas de plan — con
// `precio` ya neto del cupón, así que lo regalado no cuenta, y los reembolsos
// restando. No suman la tienda (desde el 19-dic-2026), los lotes que se le
// venden a una empresa ni los pagos del Plan Ilimitado viejo (pedido del dueño
// el 22-dic-2026: sus lavados tampoco sumaban).
//
// Los clientes con plan vigente ven su categoría pero no reciben beneficios en
// plata: eso lo decide quien aplica el beneficio, no esta función.

import { diaCaja, sumarDias } from "./fechas";
import { PLAN_ILIMITADO_LEGACY } from "./precios";
import { CORREO_RELLENO_RAICES } from "./validadores";
import { TIPO_VENTA_PRODUCTOS, TIPO_VENTA_REEMBOLSO, TIPOS_VENTA_PLAN } from "./ventas";

export type NivelId = "bronce" | "plata" | "oro" | "platino";

export interface Nivel {
  id: NivelId;
  nombre: string;
  /** Gasto mínimo en pesos (en la ventana) para estar en este nivel. */
  desde: number;
}

export const NIVELES: readonly Nivel[] = [
  { id: "bronce", nombre: "Bronce", desde: 0 },
  { id: "plata", nombre: "Plata", desde: 50_000 },
  { id: "oro", nombre: "Oro", desde: 100_000 },
  { id: "platino", nombre: "VIP", desde: 160_000 },
];

export const DIAS_VENTANA_NIVEL = 90;

/** El dueño puso a todos en Plata para partir (20-dic-2026). Nadie baja de ahí
 * hasta haber tenido una ventana completa desde ese día: desde el 19-mar-2027
 * manda solo el gasto, y quien tenga menos del corte de Plata pasa a Bronce. */
export const PARTIDA_EN_PLATA = "2026-12-20";

/** Los lotes de tickets que Administración le vende a una empresa. El Pack de
 * Tickets que el cliente compra en la web sí es gasto suyo. */
const TIPO_VENTA_EMPRESA = "Cupón Venta Empresa";

/** Lo que una venta necesita para decidir si suma a la categoría. */
export type VentaNivel = { tipo: string; precio: number; fecha: string; plan?: string | null; notas?: string | null };

/** El tipo de la venta que devolvió un reembolso de Transbank (ver
 * reembolsarVenta: `Reembolso de "<tipo>" del ...`). */
function tipoReembolsado(notas: string | null | undefined): string | null {
  return /^Reembolso(?: parcial)? de "([^"]+)"/.exec(notas || "")?.[1] ?? null;
}

/** `ventas.plan` es el plan que tenía el cliente al comprar, no lo que compró:
 * del Ilimitado solo se descuentan los pagos del plan, no las promos o tickets
 * que esos clientes compran aparte. */
const esPagoIlimitado = (plan: string | null | undefined, tipo: string | null) =>
  plan === PLAN_ILIMITADO_LEGACY && !!tipo && TIPOS_VENTA_PLAN.has(tipo);

export function cuentaParaNivel(v: VentaNivel): boolean {
  if (v.tipo === TIPO_VENTA_EMPRESA || v.tipo === TIPO_VENTA_PRODUCTOS) return false;
  if (v.tipo === TIPO_VENTA_REEMBOLSO) {
    // Devolución de la tienda (ver devolucionPos): la compra no sumaba.
    if ((v.notas || "").startsWith("Devolución de ")) return false;
    return !esPagoIlimitado(v.plan, tipoReembolsado(v.notas));
  }
  return !esPagoIlimitado(v.plan, v.tipo);
}

/** Primer día ("YYYY-MM-DD", Chile) que entra en la ventana que termina hoy. */
export function inicioVentanaNivel(ahora: Date = new Date()): string {
  return sumarDias(diaCaja(ahora.toISOString()), -(DIAS_VENTANA_NIVEL - 1));
}

const enVentana = (v: VentaNivel, desde: string) => !!v.fecha && diaCaja(v.fecha) >= desde && cuentaParaNivel(v);

/** Plata gastada dentro de la ventana. Nunca negativa: un reembolso de algo
 * comprado antes de la ventana no hunde al cliente bajo cero. */
export function gastoVentana(ventas: readonly VentaNivel[], ahora: Date = new Date()): number {
  const desde = inicioVentanaNivel(ahora);
  let total = 0;
  for (const v of ventas) if (enVentana(v, desde)) total += Number(v.precio) || 0;
  return Math.max(0, total);
}

export function nivelPorGasto(gasto: number): Nivel {
  let nivel = NIVELES[0];
  for (const n of NIVELES) if (gasto >= n.desde) nivel = n;
  return nivel;
}

/** El correo que identifica una cuenta de rewards, normalizado. null si la
 * ficha no tiene o es de relleno ("notiene@gmail.com", "xxx@hotmail.com"):
 * decenas de autos sin relación lo comparten, y sumados darían categorías y
 * regalos que no son de nadie.
 *
 * Las raíces se miran solo al comienzo, no en cualquier parte como
 * esCorreoDeRelleno: acá confundirse con un correo real ("damianocorreo@")
 * deja a un cliente sin su regalo. */
export function correoDeCuenta(email: string | null | undefined): string | null {
  const limpio = (email || "").trim().toLowerCase();
  const letras = limpio.replace(/[^a-z0-9]/g, "");
  const relleno = CORREO_RELLENO_RAICES.some((r) => letras.startsWith(r)) || limpio.endsWith("@zplash.cl") || /^(.)\1{2,}@/.test(limpio);
  return !limpio || relleno ? null : limpio;
}

/** Fichas que comparten rewards con esta: el nivel es por correo, y un correo
 * puede tener varias patentes, o una ficha sin auto creada en la tienda. Sin
 * correo propio (ver correoDeCuenta), la ficha va sola. */
export function fichasDeLaCuenta<T extends { id: string; email?: string }>(ficha: T, clientes: readonly T[]): T[] {
  const email = correoDeCuenta(ficha.email);
  if (!email) return [ficha];
  return [ficha, ...clientes.filter((c) => c.id !== ficha.id && c.email?.trim().toLowerCase() === email)];
}

export interface EstadoNivel {
  nivel: Nivel;
  /** Pesos gastados en la ventana. */
  gasto: number;
  /** null en VIP, que no tiene siguiente. */
  siguiente: Nivel | null;
  /** Pesos que faltan para subir (0 si ya está en el último). */
  faltaParaSubir: number;
  /** Avance dentro del tramo actual, 0..1 (1 en VIP). */
  avance: number;
}

/** El nivel que corresponde al gasto de la ventana, con el piso de Plata
 * mientras dure la partida (ver PARTIDA_EN_PLATA). */
function nivelVigente(gasto: number, ahora: Date): Nivel {
  const enPartida = inicioVentanaNivel(ahora) < PARTIDA_EN_PLATA;
  return nivelPorGasto(enPartida ? Math.max(gasto, NIVELES[1].desde) : gasto);
}

/** Nivel de cada ficha de la base de una sola pasada, para filtrar listas
 * largas: llamar estadoNivel por ficha recorrería todas las ventas miles de
 * veces. Mismo criterio que estadoNivel + fichasDeLaCuenta: las fichas con el
 * mismo correo de cuenta suman su gasto; sin correo propio, va sola. */
export function nivelesPorFicha(
  clientes: readonly { id: string; email?: string }[],
  ventas: readonly (VentaNivel & { clienteId: string })[],
  ahora: Date = new Date(),
): Map<string, NivelId> {
  const desde = inicioVentanaNivel(ahora);
  const gastoFicha = new Map<string, number>();
  for (const v of ventas) {
    if (v.clienteId && enVentana(v, desde)) gastoFicha.set(v.clienteId, (gastoFicha.get(v.clienteId) ?? 0) + (Number(v.precio) || 0));
  }
  const gastoCorreo = new Map<string, number>();
  for (const c of clientes) {
    const correo = correoDeCuenta(c.email);
    if (correo) gastoCorreo.set(correo, (gastoCorreo.get(correo) ?? 0) + (gastoFicha.get(c.id) ?? 0));
  }
  const niveles = new Map<string, NivelId>();
  for (const c of clientes) {
    const correo = correoDeCuenta(c.email);
    const gasto = correo ? (gastoCorreo.get(correo) ?? 0) : (gastoFicha.get(c.id) ?? 0);
    niveles.set(c.id, nivelVigente(Math.max(0, gasto), ahora).id);
  }
  return niveles;
}

export function estadoNivel(ventas: readonly VentaNivel[], ahora: Date = new Date()): EstadoNivel {
  const gasto = gastoVentana(ventas, ahora);
  const nivel = nivelVigente(gasto, ahora);
  const siguiente = NIVELES[NIVELES.indexOf(nivel) + 1] ?? null;
  if (!siguiente) return { nivel, gasto, siguiente: null, faltaParaSubir: 0, avance: 1 };
  return {
    nivel,
    gasto,
    siguiente,
    faltaParaSubir: siguiente.desde - gasto,
    avance: Math.max(0, gasto - nivel.desde) / (siguiente.desde - nivel.desde),
  };
}
