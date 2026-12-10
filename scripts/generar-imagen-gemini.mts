// Genera una imagen con Gemini a partir de un prompt y, opcionalmente, imágenes
// de referencia (estilo). Lo usamos para letreros del local (dic-2026).
//
//   npx tsx --env-file=.env.local scripts/generar-imagen-gemini.mts \
//     --prompt prompt.txt --ref public/logo-oscuro.png \
//     --salida salida.png [--aspecto 2:3] [--modelo gemini-3-pro-image]
//
// Solo manda a Google el prompt y las imágenes de referencia: nada de la base.
import { readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";

function arg(nombre: string, porDefecto?: string): string {
  const i = process.argv.indexOf(`--${nombre}`);
  const valor = i >= 0 ? process.argv[i + 1] : porDefecto;
  if (valor === undefined) throw new Error(`Falta --${nombre}`);
  return valor;
}
const refs = process.argv.flatMap((a, i) => (a === "--ref" ? [process.argv[i + 1]] : []));

const clave = process.env.GEMINI_API_KEY;
if (!clave) throw new Error("Falta GEMINI_API_KEY en .env.local");

const modelo = arg("modelo", "gemini-3-pro-image");
const prompt = readFileSync(arg("prompt"), "utf8");
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".pdf": "application/pdf" };

const partes = [
  ...refs.map((r) => ({ inlineData: { mimeType: MIME[extname(r).toLowerCase()] ?? "image/png", data: readFileSync(r).toString("base64") } })),
  { text: prompt },
];

const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": clave },
  body: JSON.stringify({
    contents: [{ parts: partes }],
    generationConfig: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: arg("aspecto", "2:3") } },
  }),
});
const json = await res.json();
if (!res.ok) {
  console.error("Error de Gemini:", json.error?.code, json.error?.message);
  process.exit(1);
}
const salidas = (json.candidates?.[0]?.content?.parts ?? []) as { text?: string; inlineData?: { data: string } }[];
const imagen = salidas.find((p) => p.inlineData)?.inlineData;
for (const p of salidas) if (p.text) console.log("Gemini dice:", p.text.trim());
if (!imagen) {
  console.error("Gemini no devolvió imagen.", json.candidates?.[0]?.finishReason ?? "");
  process.exit(1);
}
writeFileSync(arg("salida"), Buffer.from(imagen.data, "base64"));
console.log("Guardada:", arg("salida"), "· uso:", JSON.stringify(json.usageMetadata ?? {}));
