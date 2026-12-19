// Programa de rewards por niveles (nov-2026): el nivel de un cliente sale de la
// plata que gastó en lavado en los últimos 90 días móviles, en hora de Chile.
//
// "Gasto en lavado" = todas sus ventas en la ventana (lavado único del mesón y
// la web, packs, promos, VIP, upgrades, chasis y cuotas de plan X5/X3), con los
// reembolsos restando (vienen con precio negativo). No suman la tienda (POS) ni
// las ventas B2B de tickets, que no son del cliente. `precio` ya viene con el
// descuento del cupón restado, así que lo regalado no cuenta.
//
// Cortes fijados con la distribución real de nov-2026 (agente comercial, sobre
// 4.868 clientes con gasto): 52% / 24% / 15% / 6% / 3%. Quien vino con un
// ticket o un vale pagado antes de la ventana queda con gasto $0 → Bronce.
//
// Los clientes con plan vigente ven su nivel pero no reciben beneficios en
// plata (se concentran arriba solo por pagar el plan): eso lo decide quien
// aplica el beneficio, no esta función.

import { diaCaja, sumarDias } from "./fechas";
import { TIPO_VENTA_PRODUCTOS } from "./ventas";

export type NivelId = "bronce" | "plata" | "oro" | "platino" | "rubi";

export interface Nivel {
  id: NivelId;
  nombre: string;
  /** Gasto mínimo en lavado (90 días) para estar en este nivel. */
  desde: number;
}

export const NIVELES: readonly Nivel[] = [
  { id: "bronce", nombre: "Bronce", desde: 0 },
  { id: "plata", nombre: "Plata", desde: 10_000 },
  { id: "oro", nombre: "Oro", desde: 20_000 },
  { id: "platino", nombre: "Platino", desde: 40_000 },
  { id: "rubi", nombre: "Rubí", desde: 60_000 },
];

export const DIAS_VENTANA_NIVEL = 90;

/** Tipos de venta que no son gasto en lavado del cliente: la tienda y las
 * ventas de tickets a empresas (no tienen ficha de cliente). */
const TIPOS_FUERA_DE_NIVEL = new Set([TIPO_VENTA_PRODUCTOS, "Cupón Venta Empresa", "10 Tickets (Web)", "Pack Empresa 10 Tickets (Web)"]);

/** Primer día ("YYYY-MM-DD", Chile) que entra en la ventana que termina hoy. */
export function inicioVentanaNivel(ahora: Date = new Date()): string {
  return sumarDias(diaCaja(ahora.toISOString()), -(DIAS_VENTANA_NIVEL - 1));
}

/** Plata gastada en lavado dentro de la ventana. Nunca negativa: un reembolso
 * de algo comprado antes de la ventana no hunde al cliente bajo cero. */
export function gastoLavadoVentana(ventas: readonly { tipo: string; precio: number; fecha: string }[], ahora: Date = new Date()): number {
  const desde = inicioVentanaNivel(ahora);
  let total = 0;
  for (const v of ventas) {
    if (TIPOS_FUERA_DE_NIVEL.has(v.tipo)) continue;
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

export interface EstadoNivel {
  nivel: Nivel;
  gasto: number;
  /** null en Rubí, que no tiene siguiente. */
  siguiente: Nivel | null;
  /** Lo que falta gastar para subir (0 si ya está en el último). */
  faltaParaSubir: number;
  /** Avance dentro del tramo actual, 0..1 (1 en Rubí). */
  avance: number;
}

export function estadoNivel(ventas: readonly { tipo: string; precio: number; fecha: string }[], ahora: Date = new Date()): EstadoNivel {
  const gasto = gastoLavadoVentana(ventas, ahora);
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
