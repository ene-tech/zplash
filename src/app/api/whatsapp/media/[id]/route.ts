import { NextResponse } from "next/server";
import { tieneModulo } from "@/lib/session";

// Fotos, audios y stickers que mandan los clientes: el webhook solo trae el
// id del archivo (ver manejarMensajeEntrante en ../../route), y bajarlo pide
// el token de Meta, así que el chat de MensajesView los pide por acá. Meta
// los guarda ~30 días; después esto responde 404 y el chat muestra el aviso.
// El tipo lo declara quien manda el archivo, y esto se sirve desde el mismo
// dominio del panel: un "documento" HTML o SVG abierto en una pestaña correría
// con la sesión del staff. Solo estos se muestran; el resto se descarga.
const TIPOS_QUE_SE_MUESTRAN = /^(image\/(jpeg|png|webp|gif)|audio\/(aac|amr|mp4|mpeg|ogg|opus|wav|webm)|video\/(3gpp|mp4|quicktime|webm)|application\/pdf)$/;

// Extensión para lo que se descarga: sin ella Windows no sabe con qué abrirlo.
const EXTENSIONES: Record<string, string> = {
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/zip": "zip",
  "text/plain": "txt",
  "text/csv": "csv",
};

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await tieneModulo("mensajes"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { id } = await ctx.params;
  const token = process.env.META_WHATSAPP_TOKEN;
  // Solo dígitos: el id va pegado a la URL de la Graph API.
  if (!/^\d+$/.test(id) || !token) return NextResponse.json({ error: "No encontrado" }, { status: 404 });

  const auth = { Authorization: `Bearer ${token}` };
  const meta = await fetch(`https://graph.facebook.com/v25.0/${id}`, { headers: auth });
  const info = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string } | null;
  if (!meta.ok || !info?.url) return NextResponse.json({ error: "No encontrado" }, { status: 404 });

  const archivo = await fetch(info.url, { headers: auth });
  if (!archivo.ok) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  // "audio/ogg; codecs=opus": la lista mira solo el tipo, sin parámetros.
  const tipo = (info.mime_type ?? "").split(";")[0].trim().toLowerCase();
  const seMuestra = TIPOS_QUE_SE_MUESTRAN.test(tipo);
  const nombre = EXTENSIONES[tipo] ? `documento-${id}.${EXTENSIONES[tipo]}` : `documento-${id}`;
  return new NextResponse(archivo.body, {
    headers: {
      "Content-Type": seMuestra ? info.mime_type! : "application/octet-stream",
      ...(seMuestra ? {} : { "Content-Disposition": `attachment; filename="${nombre}"` }),
      "Cache-Control": "private, max-age=86400",
    },
  });
}
