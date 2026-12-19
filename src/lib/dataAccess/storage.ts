import "server-only";

import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

// Las subidas van con el cliente admin (service role), no con la anon key: la
// anon key es pública, y con las políticas de INSERT/UPDATE para anon que
// necesitaba el cliente anterior cualquiera podía pisar los banners de la
// landing o subir archivos a estos buckets. Ver
// supabase/storage-sin-escritura-anon-2026-10-02.sql, que las saca. Quién
// puede subir lo controla el guard de la Server Action (@/lib/serverActions/storage).
const COMPROBANTES_BUCKET = "comprobantes-gastos";

/** Sube el comprobante (boleta/factura escaneada) de un egreso y devuelve su URL pública, o null si falló. */
export async function subirComprobanteGasto(id: string, file: File): Promise<string | null> {
  const path = `${id}-${file.name}`;
  const { error } = await getSupabaseAdmin().storage.from(COMPROBANTES_BUCKET).upload(path, file, { upsert: true });
  if (error) {
    console.error("Error subiendo comprobante", error);
    return null;
  }
  const { data } = getSupabaseAdmin().storage.from(COMPROBANTES_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

const BANNERS_SERVICIOS_BUCKET = "banners-servicios";

/** Sube la imagen de banner de un servicio (Web Settings) y devuelve su URL pública, o null si falló. */
export async function subirBannerServicio(servicioId: string, file: File): Promise<string | null> {
  const path = `${servicioId}-${file.name}`;
  const { error } = await getSupabaseAdmin().storage.from(BANNERS_SERVICIOS_BUCKET).upload(path, file, { upsert: true });
  if (error) {
    console.error("Error subiendo banner de servicio", error);
    return null;
  }
  const { data } = getSupabaseAdmin().storage.from(BANNERS_SERVICIOS_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

const CAMARA_FILA_BUCKET = "camara-fila";
/** Cámaras de la fila: una sola foto por cámara en el bucket, la última. */
const CAMARAS_FILA: Record<number, string> = { 1: "actual.jpg", 2: "actual-2.jpg" };

/** Pisa la foto de esa cámara con la última que mandó el script del local. true si quedó guardada. */
export async function subirFotoFila(bytes: Uint8Array, camara: number): Promise<boolean> {
  const ruta = CAMARAS_FILA[camara];
  if (!ruta) return false;
  const { error } = await getSupabaseAdmin()
    .storage.from(CAMARA_FILA_BUCKET)
    .upload(ruta, bytes, { upsert: true, contentType: "image/jpeg" });
  if (error) {
    console.error("Error subiendo foto de la fila", error);
    return false;
  }
  return true;
}

/**
 * Por cámara, URL firmada corta de su última foto + cuándo se subió. Faltan
 * las que nunca subieron una. Firmadas y no públicas porque el bucket es
 * privado (ver supabase/add-camara-fila.sql): las entrega /api/cliente/fila
 * solo después de verificar quién las pide, y expiran en 60s para que no
 * sirvan de enlace permanente compartible.
 */
export async function leerFotosFila(): Promise<{ camara: number; url: string; capturadoEn: string | null }[]> {
  const bucket = getSupabaseAdmin().storage.from(CAMARA_FILA_BUCKET);
  // list() en vez de un campo propio en la base: el bucket ya guarda
  // updated_at por objeto, y es el único dato que falta (ver fotoFilaFresca).
  const { data: archivos } = await bucket.list("");
  const fotos = await Promise.all(
    Object.entries(CAMARAS_FILA).map(async ([camara, ruta]) => {
      const archivo = archivos?.find((a) => a.name === ruta);
      if (!archivo) return null;
      const { data, error } = await bucket.createSignedUrl(ruta, 60);
      if (error || !data) {
        console.error("Error firmando la foto de la fila", error);
        return null;
      }
      return { camara: Number(camara), url: data.signedUrl, capturadoEn: archivo.updated_at };
    })
  );
  return fotos.filter((f) => f !== null);
}
