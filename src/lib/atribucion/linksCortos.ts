// Links cortos de campaña. /v/CODIGO cobra un lavado y /b/CODIGO es la baja
// de SMS: estos viven en /c/ y solo redirigen.
//
// zplash.cl/c/x5 → /servicios/plan-mensual
// zplash.cl/c/x3 → /servicios/plan-x3
//
// Sin parámetros salen con utm_source=sms, utm_medium=sms y
// utm_campaign=x5_dic26 (la tanda de diciembre 2026), los dos planes. El plan
// se distingue por la página de destino y, ya en la venta, por ventas.plan y
// por ruta. Cualquier utm_* que venga en el link corto pisa solo ese campo,
// así el mismo /c/x5 sirve para un correo con otros UTMs. El resto de la
// query (fbclid, utm_content, etc.) se pasa tal cual.

const DESTINOS: Record<string, string> = {
  x5: "/servicios/plan-mensual",
  x3: "/servicios/plan-x3",
};

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

const DEFAULTS: Partial<Record<(typeof UTM_KEYS)[number], string>> = {
  utm_source: "sms",
  utm_medium: "sms",
  utm_campaign: "x5_dic26",
};

const MAX_LARGO = 200;
const MAX_EXTRAS = 15;

function recortar(valor: string | null): string | undefined {
  if (!valor) return undefined;
  const limpio = valor.replace(/[\u0000\r\n]/g, "").trim().slice(0, MAX_LARGO);
  return limpio || undefined;
}

/** Path + query de destino, o null si el código no es un link corto. */
export function destinoLinkCorto(codigo: string, params: URLSearchParams): string | null {
  const destino = DESTINOS[codigo.trim().toLowerCase()];
  if (!destino) return null;

  const q = new URLSearchParams();
  for (const key of UTM_KEYS) {
    const valor = recortar(params.get(key)) || DEFAULTS[key];
    if (valor) q.set(key, valor);
  }

  let extras = 0;
  for (const [key, value] of params.entries()) {
    if (key.startsWith("utm_") || extras >= MAX_EXTRAS) continue;
    const nombre = recortar(key);
    const valor = recortar(value);
    if (!nombre || !valor || nombre.length > 40) continue;
    q.append(nombre, valor);
    extras += 1;
  }

  return `${destino}?${q.toString()}`;
}
