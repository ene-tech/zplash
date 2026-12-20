import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Builds de las instancias de pruebas (NEXT_DIST_DIR) y la app nativa.
    ".next-*/**",
    "app-movil/**",
  ]),
  // Diagnósticos y campañas de una sola vez, corridos a mano contra la base:
  // ahí el tipado estricto no aporta, y sus errores tenían el CI siempre en
  // rojo, así que nunca llegaba a correr las pruebas ni el build.
  {
    files: ["scripts/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);

export default eslintConfig;
