import GoRide from "@/components/ui/goride";

// Portada de la landing (reemplaza a LandingHero desde 25-nov-2026): el hero
// "goride" de 21st.dev adaptado a Zplash. Mapa de Temuco con autos andando y un
// celular que muestra la cuenta de una patente (lavados que le quedan). Sin el
// menú propio del componente (arriba va SiteNav) y sin la pantalla de carga.

// Carrusel del banner: túnel y estaciones de aspirado, se turnan cada 6 s
// (aspirado corrido a la derecha: en celular el auto y las últimas aspiradoras quedan fuera del celular dibujado)
const FOTOS_PORTADA = [
  "/tunel/prelavado-portada12.jpg",
  { src: "/tunel/aspirado-portada2.jpg", posicion: "88% 50%" },
];

export default function HeroZplash() {
  return (
    <GoRide
      conMenu={false}
      conSplash={false}
      fondo={FOTOS_PORTADA}
      theme={{ accent: "#FFC72C", accentSoft: "#FFF1C7" }}
      brand={{ name: "Zplash", href: "/" }}
      copy={{
        headline: "Tu auto brillante,",
        phrases: ["en 5 minutos.", "sin bajarte.", "no necesitas reservas.", "abierto todos los días."],
        phraseEvery: 2.8,
        lede: "Ahorra Tiempo y Dinero!",
        primary: { label: "VER PRECIOS Y PLANES", hover: "Compra por la web", href: "#lavados" },
        secondary: { label: "Cómo funciona", href: "#como-funciona" },
        stores: [],
        rating: "",
        ratingNote: "",
        stat: { value: "", label: "" },
        riders: [],
      }}
      live={{
        tag: "TEMUCO",
        cities: [
          // Cortos: el recuadro toma el ancho del más largo y en celular debe caber en una línea
          { name: "Full Túnel en minutos", rides: 0 },
          { name: "Aspirado autoservicio", rides: 0 },
          { name: "Abierto todos los días", rides: 0 },
        ],
        every: 3.2,
      }}
      tagline="Lavado por túnel · Temuco"
    />
  );
}
