// Programa de rewards por niveles (nov-2026): el nivel de un cliente sale de la
// plata que gastó en lavado y tienda en los últimos 90 días móviles, en hora de Chile.
//
// Gasto = todas sus ventas en la ventana (lavado único del mesón y
// la web, packs, promos, VIP, upgrades, chasis y cuotas de plan X5/X3), con los
// reembolsos restando (vienen con precio negativo). La tienda (POS) suma desde
// el 19-dic-2026 (pedido del dueño), pero solo si la venta quedó con cliente.
// `precio` ya viene con el descuento del cupón restado, así que lo regalado no
// cuenta.
//
// Son 4 desde el 19-dic-2026 (el dueño sacó Rubí, que partía en $60.000).
// Cortes fijados con la distribución real de nov-2026 (agente comercial, sobre
// 4.868 clientes con gasto): 52% / 24% / 15% / 6% / 3%. Quien vino con un
// ticket o un vale pagado antes de la ventana queda con gasto $0 → Bronce.
//
// Los clientes con plan vigente ven su nivel pero no reciben beneficios en
// plata (se concentran arriba solo por pagar el plan): eso lo decide quien
// aplica el beneficio, no esta función.

import { diaCaja, sumarDias } from "./fechas";
import { CORREO_RELLENO_RAICES } from "./validadores";

export type NivelId = "bronce" | "plata" | "oro" | "platino";

export interface Nivel {
  id: NivelId;
  nombre: string;
  /** Gasto mínimo (en la ventana) para estar en este nivel. */
  desde: number;
}

export const NIVELES: readonly Nivel[] = [
  { id: "bronce", nombre: "Bronce", desde: 0 },
  { id: "plata", nombre: "Plata", desde: 10_000 },
  { id: "oro", nombre: "Oro", desde: 20_000 },
  { id: "platino", nombre: "VIP", desde: 40_000 },
];

export const DIAS_VENTANA_NIVEL = 90;

/** Los lotes de tickets que Administración le vende a una empresa. El Pack de
 * Tickets que el cliente compra en la web sí es gasto suyo. */
const TIPO_FUERA_DE_NIVEL = "Cupón Venta Empresa";

/** Primer día ("YYYY-MM-DD", Chile) que entra en la ventana que termina hoy. */
export function inicioVentanaNivel(ahora: Date = new Date()): string {
  return sumarDias(diaCaja(ahora.toISOString()), -(DIAS_VENTANA_NIVEL - 1));
}

/** Plata gastada en lavado y tienda dentro de la ventana. Nunca negativa: un reembolso
 * de algo comprado antes de la ventana no hunde al cliente bajo cero. */
export function gastoVentana(ventas: readonly { tipo: string; precio: number; fecha: string }[], ahora: Date = new Date()): number {
  const desde = inicioVentanaNivel(ahora);
  let total = 0;
  for (const v of ventas) {
    if (v.tipo === TIPO_FUERA_DE_NIVEL) continue;
    if (!v.fecha || diaCaja(v.fecha) < desde) continue;
    total += Number(v.precio) || 0;
  }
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

/** Lo que falta para subir, dicho en lavados Full Túnel a precio normal (el
 * nivel se sigue calculando en plata). Redondea hacia arriba: con esa cantidad
 * sube seguro. */
export function lavadosParaSubir(faltaParaSubir: number, precioLavado: number): number {
  return precioLavado > 0 ? Math.ceil(faltaParaSubir / precioLavado) : 0;
}

export interface EstadoNivel {
  nivel: Nivel;
  gasto: number;
  /** null en VIP, que no tiene siguiente. */
  siguiente: Nivel | null;
  /** Lo que falta gastar para subir (0 si ya está en el último). */
  faltaParaSubir: number;
  /** Avance dentro del tramo actual, 0..1 (1 en VIP). */
  avance: number;
}

export function estadoNivel(ventas: readonly { tipo: string; precio: number; fecha: string }[], ahora: Date = new Date()): EstadoNivel {
  const gasto = gastoVentana(ventas, ahora);
  const nivel = nivelPorGasto(gasto);
  const siguiente = NIVELES[NIVELES.indexOf(nivel) + 1] ?? null;
  if (!siguiente) return { nivel, gasto, siguiente: null, faltaParaSubir: 0, avance: 1 };
  return {
    nivel,
    gasto,
    siguiente,
    faltaParaSubir: siguiente.desde - gasto,
    avance: Math.min(1, Math.max(0, (gasto - nivel.desde) / (siguiente.desde - nivel.desde))),
  };
}
