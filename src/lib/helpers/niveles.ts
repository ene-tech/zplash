// Categoría del cliente en el programa de rewards: cuántas veces pasó por el
// túnel en los últimos 90 días móviles, en hora de Chile, sumando todas las
// patentes de su cuenta. Hasta el 19-dic-2026 salía de la plata gastada; el
// dueño la cambió a pasadas ese día.
//
// Cuenta cualquier pasada (plan, ticket, regalo o lavado único) con la misma
// regla que la tarjeta de fidelidad (ver cuentaComoPasada). Las cuentas con
// alguna pasada se repartían así ese día: 87% Bronce, 10% Plata, 2,6% Oro y
// 0,3% VIP.
//
// Los clientes con plan vigente ven su categoría pero no reciben beneficios en
// plata: eso lo decide quien aplica el beneficio, no esta función.

import { diaCaja, sumarDias } from "./fechas";
import { cuentaComoPasada, type Pasada } from "./fidelidad";
import { CORREO_RELLENO_RAICES } from "./validadores";

export type NivelId = "bronce" | "plata" | "oro" | "platino";

export interface Nivel {
  id: NivelId;
  nombre: string;
  /** Pasadas mínimas (en la ventana) para estar en este nivel. */
  desde: number;
}

export const NIVELES: readonly Nivel[] = [
  { id: "bronce", nombre: "Bronce", desde: 0 },
  { id: "plata", nombre: "Plata", desde: 5 },
  { id: "oro", nombre: "Oro", desde: 10 },
  { id: "platino", nombre: "VIP", desde: 16 },
];

export const DIAS_VENTANA_NIVEL = 90;

/** El dueño puso a todos en Plata para partir (20-dic-2026). Nadie baja de ahí
 * hasta haber tenido una ventana completa desde ese día: desde el 19-mar-2027
 * manda solo la cantidad de pasadas, y quien tenga menos de 5 pasa a Bronce. */
export const PARTIDA_EN_PLATA = "2026-12-20";

/** Primer día ("YYYY-MM-DD", Chile) que entra en la ventana que termina hoy. */
export function inicioVentanaNivel(ahora: Date = new Date()): string {
  return sumarDias(diaCaja(ahora.toISOString()), -(DIAS_VENTANA_NIVEL - 1));
}

export function pasadasVentana(ingresos: readonly Pasada[], ahora: Date = new Date()): number {
  const desde = inicioVentanaNivel(ahora);
  return ingresos.filter((i) => cuentaComoPasada(i) && diaCaja(i.fecha) >= desde).length;
}

export function nivelPorPasadas(pasadas: number): Nivel {
  let nivel = NIVELES[0];
  for (const n of NIVELES) if (pasadas >= n.desde) nivel = n;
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
  /** Pasadas en la ventana. */
  pasadas: number;
  /** null en VIP, que no tiene siguiente. */
  siguiente: Nivel | null;
  /** Lavados que faltan para subir (0 si ya está en el último). */
  faltaParaSubir: number;
  /** Avance dentro del tramo actual, 0..1 (1 en VIP). */
  avance: number;
}

/** El nivel que corresponde a las pasadas de la ventana, con el piso de Plata
 * mientras dure la partida (ver PARTIDA_EN_PLATA). */
function nivelVigente(pasadas: number, ahora: Date): Nivel {
  const enPartida = inicioVentanaNivel(ahora) < PARTIDA_EN_PLATA;
  return nivelPorPasadas(enPartida ? Math.max(pasadas, NIVELES[1].desde) : pasadas);
}

/** Nivel de cada ficha de la base de una sola pasada, para filtrar listas
 * largas: llamar estadoNivel por ficha recorrería todos los ingresos miles de
 * veces. Mismo criterio que estadoNivel + fichasDeLaCuenta: las fichas con el
 * mismo correo de cuenta suman sus pasadas; sin correo propio, va sola. */
export function nivelesPorFicha(
  clientes: readonly { id: string; email?: string }[],
  ingresos: readonly (Pasada & { clienteId: string })[],
  ahora: Date = new Date(),
): Map<string, NivelId> {
  const desde = inicioVentanaNivel(ahora);
  const pasadasFicha = new Map<string, number>();
  for (const i of ingresos) {
    if (cuentaComoPasada(i) && diaCaja(i.fecha) >= desde) pasadasFicha.set(i.clienteId, (pasadasFicha.get(i.clienteId) ?? 0) + 1);
  }
  const pasadasCorreo = new Map<string, number>();
  for (const c of clientes) {
    const correo = correoDeCuenta(c.email);
    if (correo) pasadasCorreo.set(correo, (pasadasCorreo.get(correo) ?? 0) + (pasadasFicha.get(c.id) ?? 0));
  }
  const niveles = new Map<string, NivelId>();
  for (const c of clientes) {
    const correo = correoDeCuenta(c.email);
    const pasadas = correo ? (pasadasCorreo.get(correo) ?? 0) : (pasadasFicha.get(c.id) ?? 0);
    niveles.set(c.id, nivelVigente(pasadas, ahora).id);
  }
  return niveles;
}

export function estadoNivel(ingresos: readonly Pasada[], ahora: Date = new Date()): EstadoNivel {
  const pasadas = pasadasVentana(ingresos, ahora);
  const nivel = nivelVigente(pasadas, ahora);
  const siguiente = NIVELES[NIVELES.indexOf(nivel) + 1] ?? null;
  if (!siguiente) return { nivel, pasadas, siguiente: null, faltaParaSubir: 0, avance: 1 };
  return {
    nivel,
    pasadas,
    siguiente,
    faltaParaSubir: siguiente.desde - pasadas,
    avance: Math.max(0, pasadas - nivel.desde) / (siguiente.desde - nivel.desde),
  };
}
