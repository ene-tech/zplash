// Contenido de marketing por servicio para la landing de producto en
// /servicios/[id] (banner + "Cómo funciona"). No vive en la tabla `servicios`
// porque es copy editorial, no dato operativo — se edita acá a mano, igual
// que los textos fijos de FaqTab/VentaEmpresaInfoTab. Lavado Full Tunnel y
// Plan Mensual tienen su propia landing (/servicios/full-tunnel,
// /servicios/plan-mensual) con copy propio, así que no están acá.
export interface ServicioContenido {
  descripcion: string;
  videoUrl?: string; // TODO: reemplazar por el video real del banner cuando esté listo
  /** Foto propia del servicio en public/ (ej. "/servicios/chasis-grafitado-real.jpg"). Sin ella cae a la genérica. */
  imagen?: string;
  /** Rótulo chico sobre el título en /servicios/[id]. Sin él dice "Detailing". */
  eyebrow?: string;
  /** Frase corta bajo el título en la primera pantalla (AgendarPorPantallas). Sin ella va la descripción. */
  bajada?: string;
  /** Foto de fondo de las pantallas: vertical para el celular y ancha para escritorio. Sin ella va `imagen`. */
  fondo?: { alto: string; ancho: string; pie?: string };
  /** Qué incluye, en viñetas cortas, para la pantalla de servicio (AgendarPorPantallas). Sin ellas va la descripción. */
  puntos?: string[];
  /** Producto que se aplica, con su foto en public/. */
  producto?: { nombre: string; foto: string };
  /** Lo que se lleva gratis al agendar: anuncio sobre el resumen final (AgendarPorPantallas). */
  regalo?: string;
}

export const IMAGEN_SERVICIO_GENERICA = "/fondo-producto.jpg";

export const SERVICIO_CONTENIDO: Record<string, ServicioContenido> = {
  "detailing-mediano": {
    descripcion:
      "Limpieza completa por dentro y por fuera: carrocería, llantas, vidrios, interior aspirado y detallado. Precio según el tamaño de tu vehículo. Se agenda con horario para asegurar tu cupo.",
  },
  tapiz: {
    descripcion:
      "Lavado profundo de los asientos (2 corridas) con máquina extractora e inyección de agua caliente, que remueve manchas y olores que la aspiradora no saca.",
  },
  alfombra: {
    descripcion: "Lavado profundo de la alfombra del piso con máquina extractora, dejándola libre de manchas y olores.",
  },
  techo: {
    descripcion: "Limpieza profunda de la tapicería del techo interior, removiendo manchas y restos de humedad u olores.",
  },
  motor: {
    descripcion:
      "Desengrasado y lavado del compartimento del motor, cuidando los componentes eléctricos. Mejora la apariencia y ayuda a detectar filtraciones a tiempo.",
  },
  chasis: {
    descripcion: "Lavado a presión del chasis y bajos del vehículo, sacando barro y tierra acumulada.",
  },
  "chasis-grafitado": {
    eyebrow: "Cuidado del chasis",
    imagen: "/servicios/chasis-grafitado-real.jpg",
    bajada: "Sacamos el barro, la grasa y el óxido de los bajos de tu auto. Agendas gratis y pagas en el local.",
    // El "después" de las fotos del local visto desde más lejos, con el auto
    // completo (pedido del dueño, 19-dic-2026). El entorno lo completó Gemini y
    // el chasis lleva Ducha Grafitada: por eso el pie dice "referencial".
    fondo: {
      alto: "/servicios/chasis-completo-alto-v5.jpg",
      ancho: "/servicios/chasis-completo-ancho-v5.jpg",
      pie: "Foto: chasis con Ducha Grafitada, imagen referencial.",
    },
    puntos: ["Limpieza de grasas y aceites", "Limpieza de residuos férricos y óxidos"],
    // El mesón lo da como pasada por el túnel de la cita del día (IDS_SERVICIOS_TUNEL_LIBRE).
    regalo: "Tienes un lavado gratis para usar después de tu lavado de chasis",
    descripcion:
      "Levantamos el vehículo en elevador, lavamos los bajos con hidrolavadora y aplicamos una ducha química alcalina que retira barro, grasa y aceite, y luego una ducha química ácida que retira el óxido. Se termina con un enjuague.",
  },
  "ducha-grafitada": {
    eyebrow: "Cuidado del chasis",
    imagen: "/servicios/ducha-grafitada-antes-despues.jpg",
    puntos: ["Protege contra la corrosión por 6 meses", "Protege y lubrica gomas, bujes y soportes", "Reduce ruidos"],
    producto: { nombre: "Lubristone Grafitada Transparente", foto: "/servicios/lubristone-grafitada.jpg" },
    descripcion:
      "Se agrega a un Lavado de Chasis: ducha grafitada transparente que deja el chasis protegido contra la corrosión por 6 meses, y lubricación de los bujes de goma y los soportes bajo el motor y el chasis.",
  },
  "transformador-oxido-wurth": {
    eyebrow: "Cuidado del chasis",
    imagen: "/servicios/transformador-oxido-wurth-v5.jpg",
    puntos: ["Convierte el óxido superficial en una capa protectora", "Protege contra la corrosión", "Deja el chasis pintado"],
    descripcion:
      "Para vehículos con principios de óxido. Se agrega a un Lavado de Chasis: pintamos el chasis con un anticorrosivo de triple acción, que convierte el óxido superficial en una capa protectora.",
  },
  "antigravilla-bajos": {
    eyebrow: "Cuidado del chasis",
    imagen: "/servicios/antigravilla-bajos-v5.jpg",
    descripcion:
      "Se agrega a un Lavado de Chasis: aplicación de antigravilla y protector de bajos, que protege el chasis de los golpes de piedras y de la corrosión.",
  },
};

const CONTENIDO_DEFAULT: ServicioContenido = {
  descripcion: "Servicio disponible en ZPlash. Consulta más detalles en el local o por WhatsApp.",
};

export function obtenerContenidoServicio(id: string): ServicioContenido {
  return SERVICIO_CONTENIDO[id] ?? CONTENIDO_DEFAULT;
}
