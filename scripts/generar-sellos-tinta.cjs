// Dibuja los timbres de tinta de la tarjeta de fidelidad (public/sellos/*.png)
// con la Z del logo. Van ya dibujados y no como filtros SVG en vivo: 12 filtros
// de ruido por pantalla pesan en un teléfono lento.
//   node scripts/generar-sellos-tinta.cjs
const sharp = require("sharp");

// Z del logo (trazada sobre public/logo-oscuro.png) dentro de un doble anillo.
const DIBUJO = `
  <circle cx="120" cy="120" r="103" fill="none" stroke="#1a1815" stroke-width="9"/>
  <circle cx="120" cy="120" r="90" fill="none" stroke="#1a1815" stroke-width="3"/>
  <g transform="translate(120 120) scale(1.04) translate(-60 -68)" fill="#1a1815">
    <path d="M29 1H120.5L116 20H25Z"/>
    <path d="M25 26H114.5L110.5 44 55 87H100L96 108H5L8.5 90 66 47H21.5Z"/>
    <path d="M4.5 115H95.5L91 135H0Z"/>
  </g>`;

const timbre = (semilla, luz) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
  <defs>
    <filter id="tinta" x="0" y="0" width="240" height="240" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <!-- Borde irregular, como goma sobre papel. -->
      <feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2" seed="${semilla}" result="borde"/>
      <feDisplacementMap in="SourceGraphic" in2="borde" scale="5" xChannelSelector="R" yChannelSelector="G" result="forma"/>
      <!-- Puntitos donde la tinta no agarró. -->
      <feTurbulence type="fractalNoise" baseFrequency=".32" numOctaves="3" seed="${semilla + 7}" result="grano"/>
      <feColorMatrix in="grano" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -9 0 0 0 6.7" result="poros"/>
      <feComposite in="forma" in2="poros" operator="in" result="porosa"/>
      <!-- Zonas con menos presión. -->
      <feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="${semilla + 13}" result="nube"/>
      <feColorMatrix in="nube" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 -2.6 0 0 ${luz}" result="presion"/>
      <feComposite in="porosa" in2="presion" operator="in"/>
    </filter>
  </defs>
  <g filter="url(#tinta)">${DIBUJO}</g>
</svg>`;

(async () => {
  for (const [i, [semilla, luz]] of [[3, 2.4], [21, 2.3], [58, 2.4]].entries()) {
    const { size } = await sharp(Buffer.from(timbre(semilla, luz))).png({ compressionLevel: 9, palette: true, colours: 32 }).toFile(`public/sellos/z-${i + 1}.png`);
    console.log(`z-${i + 1}.png`, size);
  }
})();
