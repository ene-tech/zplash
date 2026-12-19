import type { TamanoVehiculo } from "@/types";

/**
 * Autos comunes en Chile por marca y tamaño, para cotizar el lavado de chasis
 * eligiendo marca y modelo en vez de la letra (19-dic-2026). Criterio (los SUV y
 * furgones chicos pagan como auto chico, decisión del usuario):
 *   s  = city car y hatchback
 *   m  = sedán, station wagon, SUV chica (Groove, Creta) y furgón chico (Kangoo)
 *   l  = SUV mediana de 2 filas y pick-up cabina simple o doble
 *   xl = pick-up grande, van o furgón y SUV de 3 filas
 * Para agregar un modelo basta con sumarlo a la lista de su tamaño.
 */
const CATALOGO: Record<string, Partial<Record<TamanoVehiculo, string>>> = {
  Audi: { s: "A1, A3 Sportback", m: "A3 Sedán, A4, A5, A6, Q2", l: "Q3, Q5, e-tron", xl: "Q7, Q8" },
  BAIC: { m: "X25, X35", l: "X55, BJ40" },
  BMW: { s: "Serie 1, i3", m: "Serie 2, Serie 3, Serie 4, Serie 5, X1, X2", l: "X3, X4, X5, X6", xl: "X7" },
  BYD: { s: "Dolphin, Dolphin Mini", m: "Seal, Yuan Pro", l: "Yuan Plus, Song Plus, Song Pro, Shark", xl: "Tang" },
  Changan: { m: "Alsvin, Eado, CS15, CS35, CS35 Plus", l: "CS55, CS55 Plus, CS75, UNI-T, UNI-K, Hunter", xl: "CS95, M201, MD201, Star" },
  Chery: { s: "QQ, IQ, Face, Beat", m: "Fulwin, Skin, Arrizo 3, Arrizo 5, Tiggo 2, Tiggo 3, Tiggo 4", l: "Tiggo, Tiggo 7", xl: "Tiggo 8" },
  Chevrolet: {
    s: "Aveo, Corsa, Spark, Spark GT, Celta, Onix Hatchback, Bolt",
    m: "Sail, Onix Sedán, Prisma, Cruze, Optra, Cavalier, Malibu, Corsa Sedán, Astra, Sonic, Groove, Tracker, Trax",
    l: "Captiva, Equinox, Blazer, S10, D-Max, LUV, LUV D-Max, Colorado, Montana",
    xl: "Silverado, Tahoe, Suburban, Traverse, Trailblazer, Spin, Orlando, N300, N400",
  },
  Citroën: {
    s: "C1, C3, C4, DS3",
    m: "C-Elysée, C5, Xsara, Berlingo, C3 Aircross, C4 Cactus, Basalt",
    l: "C5 Aircross",
    xl: "C4 Grand Picasso, Jumpy, Jumper",
  },
  Dodge: { s: "Caliber", m: "Charger, Challenger", l: "Nitro", xl: "Journey, Durango, Caravan, Dakota" },
  DFSK: { l: "Glory 500, Glory 560, C31, C32, K01", xl: "Glory 580, C35, C37, K07" },
  Dongfeng: { l: "AX4, AX7, T5, Rich 6", xl: "SX6" },
  Exeed: { l: "LX, TXL", xl: "VX" },
  Fiat: {
    s: "500, Uno, Palio, Punto, Mobi, Argo",
    m: "Cronos, Siena, Grand Siena, Linea, Tipo, Fiorino, Dobló, Pulse, Fastback, 500X",
    l: "Strada, Toro",
    xl: "Ducato, Scudo",
  },
  Ford: {
    s: "Fiesta, Ka, Focus Hatchback",
    m: "Focus Sedán, Fusion, Mustang, EcoSport",
    l: "Escape, Territory, Bronco Sport, Bronco, Edge, Ranger, Maverick",
    xl: "F-150, Raptor, Explorer, Expedition, Transit",
  },
  Foton: { l: "Tunland, G7, G9", xl: "View, Gratour, Midi" },
  GAC: { m: "GA4, Empow, GS3, Emzoom", l: "GS4, Emkoo", xl: "GS8, GN6" },
  Geely: { s: "LC", m: "CK, MK, Emgrand, EC7, GX3, GX3 Pro, Coolray", l: "Azkarra, Geometry C", xl: "Okavango" },
  "Great Wall": { s: "Florid, C20R", m: "Voleex C30", l: "Wingle 5, Wingle 7, Poer, Haval H3, Haval H5, M4" },
  Haval: { m: "H1, H2, Jolion", l: "H6, Dargo", xl: "H9" },
  Honda: { s: "Fit, City Hatchback", m: "City Sedán, Civic, Accord, WR-V, HR-V", l: "ZR-V, CR-V, Ridgeline", xl: "Pilot, Odyssey" },
  Hyundai: {
    s: "Atos, i10, Grand i10, i20, i30, Getz, HB20, Eon",
    m: "Accent, Verna, Elantra, Sonata, Ioniq, Veloster, Grand i10 Sedán, Venue, Creta, Kona",
    l: "Tucson",
    xl: "Santa Fe, Palisade, Veracruz, Creta Grand, H1, Staria, Porter",
  },
  JAC: { s: "J2, S1", m: "J3, J4, J5, J6, JS2, JS3, S2, S3", l: "JS4, S5, T6, T8", xl: "JS8, Refine, Sunray" },
  Jaecoo: { l: "J7" },
  Jeep: { m: "Renegade", l: "Compass, Patriot, Cherokee, Grand Cherokee, Wrangler, Liberty", xl: "Commander, Grand Cherokee L, Gladiator" },
  Jetour: { l: "X70, Dashing, T2", xl: "X70 Plus, X90 Plus" },
  Jim: { l: "Maxus T60" },
  Kia: {
    s: "Morning, Picanto, Rio 5, Rio Hatchback",
    m: "Rio Sedán, Cerato, Soluto, K3, Optima, Soul, Pride, Spectra, Sonet, Seltos, Stonic, Niro",
    l: "Sportage, EV5, EV6",
    xl: "Sorento, Mohave, Telluride, Carens, Carnival, Frontier",
  },
  "Land Rover": {
    l: "Range Rover Evoque, Range Rover Velar, Range Rover Sport, Freelander",
    xl: "Discovery, Discovery Sport, Defender, Range Rover",
  },
  Lexus: { s: "CT", m: "IS, ES, UX", l: "NX, RX", xl: "GX, LX" },
  Mahindra: { m: "KUV100, XUV300, XUV 3XO", l: "Thar, Pik Up, Scorpio Pik Up", xl: "XUV500, XUV700, Scorpio" },
  Maxus: { l: "D60, T60, T90", xl: "D90, G10, Deliver 9, V80, C35" },
  Mazda: {
    s: "Mazda 2, Demio, Mazda 3 Sport",
    m: "Mazda 2 Sedán, Mazda 3 Sedán, Mazda 6, 323, CX-3, CX-30",
    l: "CX-5, CX-50, CX-60, CX-7, BT-50",
    xl: "CX-9, CX-90, Mazda 5",
  },
  "Mercedes-Benz": {
    s: "Clase A",
    m: "Clase A Sedán, CLA, Clase C, Clase E, GLA",
    l: "GLC, GLK, GLE, Clase ML, Clase X",
    xl: "GLB, GLS, Clase G, Vito, Viano, Sprinter",
  },
  MG: { s: "MG 3, MG 4", m: "MG 5, MG 6, MG 350, MG GT, ZS, ZX", l: "HS, One, RX5", xl: "RX8" },
  Mini: { s: "Cooper, One", m: "Clubman, Countryman, Paceman" },
  Mitsubishi: {
    s: "Mirage",
    m: "Lancer, Galant, ASX",
    l: "Eclipse Cross, L200, Katana",
    xl: "Outlander, Montero, Montero Sport, Pajero, L300",
  },
  Nissan: {
    s: "March, Note, Leaf",
    m: "Tiida, Versa, Sentra, V16, Almera, Altima, NV200, Kicks, Juke",
    l: "Qashqai, X-Trail, Murano, Navara, NP300, Terrano, Frontier",
    xl: "Pathfinder, Patrol, Armada, Urvan",
  },
  Omoda: { m: "C5, E5" },
  Opel: { s: "Corsa, Astra", m: "Insignia, Combo, Crossland, Mokka", l: "Grandland", xl: "Vivaro, Zafira" },
  Peugeot: {
    s: "107, 108, 206, 207, 208, 307, 308",
    m: "301, 405, 406, 407, 408, 508, Partner, 2008",
    l: "3008, 4008, Landtrek",
    xl: "5008, Expert, Boxer, Traveller",
  },
  Porsche: { m: "911, Boxster, Cayman, Panamera, Taycan", l: "Macan, Cayenne" },
  RAM: { l: "700, Rampage", xl: "1000, 1500, 2500" },
  Renault: {
    s: "Clio, Sandero, Kwid, Zoe, Mégane Hatchback, Stepway",
    m: "Express, Kangoo, Dokker, Symbol, Logan, Fluence, Mégane Sedán, Kardian, Duster, Captur, Arkana",
    l: "Koleos, Oroch, Alaskan",
    xl: "Trafic, Master",
  },
  Samsung: { m: "SM3, SM5", l: "QM5" },
  Seat: { s: "Ibiza, León", m: "Toledo, Córdoba, Arona", l: "Ateca", xl: "Tarraco" },
  Skoda: { s: "Fabia, Scala", m: "Rapid, Octavia, Superb, Kamiq, Yeti", l: "Karoq", xl: "Kodiaq" },
  SsangYong: { m: "Tivoli, XLV", l: "Korando, Torres, Actyon, Actyon Sports, Musso, Grand Musso", xl: "Rexton, Stavic" },
  Subaru: { s: "Impreza Hatchback", m: "Impreza Sedán, Legacy, WRX, XV, Crosstrek", l: "Forester, Outback", xl: "Evoltis, Tribeca" },
  Suzuki: {
    s: "Alto, Celerio, Swift, Baleno, S-Presso, Ignis, Maruti",
    m: "Dzire, Ciaz, Aerio, SX4 Sedán, Fronx, Vitara, Jimny, S-Cross, SX4",
    l: "Grand Vitara, Grand Nomade",
    xl: "Ertiga, XL7, APV, Carry",
  },
  Tesla: { m: "Model 3, Model S", l: "Model Y", xl: "Model X" },
  Toyota: {
    s: "Yaris Hatchback, Yaris Sport, Prius C, Auris",
    m: "Yaris Sedán, Corolla, Prius, Camry, Tercel, Raize, Yaris Cross, C-HR, Urban Cruiser",
    l: "Corolla Cross, RAV4, Hilux, Tacoma",
    xl: "Fortuner, 4Runner, Land Cruiser, Land Cruiser Prado, Highlander, Sequoia, Tundra, Rush, Hiace",
  },
  Volkswagen: {
    s: "Gol, Polo, Golf, Up!, Fox, Escarabajo, New Beetle",
    m: "Voyage, Virtus, Bora, Vento, Jetta, Passat, Gol Sedán, Caddy, Nivus, T-Cross",
    l: "Taos, Tiguan, Touareg, Saveiro, Amarok",
    xl: "Tiguan Allspace, Atlas, Transporter, Crafter",
  },
  Volvo: { s: "C30, V40", m: "S40, S60, S90, V60, EX30, XC40, C40", l: "XC60", xl: "XC90" },
};

const porNombre = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

const MODELOS = new Map(
  Object.entries(CATALOGO).map(([marca, tamanos]) => [
    marca,
    new Map(Object.entries(tamanos).flatMap(([t, lista]) => lista.split(", ").map((m) => [m, t as TamanoVehiculo] as const))),
  ])
);

export const MARCAS = [...MODELOS.keys()].sort(porNombre);

export const modelosDe = (marca: string): string[] => [...(MODELOS.get(marca)?.keys() ?? [])].sort(porNombre);

/** Tamaño de un modelo del catálogo, o null si no está. */
export const tamanoDeModelo = (marca: unknown, modelo: unknown): TamanoVehiculo | null =>
  MODELOS.get(marca as string)?.get(modelo as string) ?? null;

/** El catálogo en texto, una marca por línea, para las instrucciones del agente
 * de WhatsApp: así cotiza el mismo tamaño que la web. */
export const textoCatalogoVehiculos = () =>
  Object.entries(CATALOGO)
    .map(([marca, t]) => `- ${marca}: ${Object.entries(t).map(([k, lista]) => `${k.toUpperCase()} = ${lista}`).join("; ")}`)
    .join("\n");

/** Valor de los selects cuando la marca o el modelo no está en la lista: ahí se
 * elige el tipo de vehículo y de eso sale el tamaño. */
export const NO_ESTA = "otro";

export type VehiculoElegido = { marca: string; modelo: string; tamano: TamanoVehiculo | null };

export const VEHICULO_VACIO: VehiculoElegido = { marca: "", modelo: "", tamano: null };

/** Vehículo que viene en la URL desde la portada. Un modelo del catálogo manda
 * sobre el tamaño; si solo viene el tamaño, se toma como "no está en la lista". */
export function vehiculoDesdeUrl(q: { marca?: unknown; modelo?: unknown; tamano: TamanoVehiculo | null }): VehiculoElegido {
  const marca = typeof q.marca === "string" && MODELOS.has(q.marca) ? q.marca : "";
  const delModelo = tamanoDeModelo(marca, q.modelo);
  if (delModelo) return { marca, modelo: q.modelo as string, tamano: delModelo };
  if (q.tamano) return { marca: marca || NO_ESTA, modelo: NO_ESTA, tamano: q.tamano };
  return VEHICULO_VACIO;
}
