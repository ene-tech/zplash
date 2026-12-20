import "server-only";

// Mensajes directos de Instagram por la API de Meta (Instagram conectado a la
// página de Facebook, el mismo camino que usa la publicación de
// /api/redes/publicar). Necesita los permisos instagram_manage_messages y, para
// leer comentarios, instagram_manage_comments en la app de Meta.
//
// Token: INSTAGRAM_TOKEN (el de usuario del sistema que genera el caso de uso
// "API de Instagram" en Meta) o, si no está, META_ADS_TOKEN. Con él se pide el
// token de la página, que es el que manda los DM; si el token ya es de página,
// esa misma consulta lo devuelve. Queda en memoria mientras viva la función.

const API = "https://graph.facebook.com/v25.0";
const PAGINA = process.env.META_ADS_PAGE_ID || "469580279582351";

let tokenPaginaCache: string | null = null;

async function tokenPagina(): Promise<string> {
  if (tokenPaginaCache) return tokenPaginaCache;
  const base = process.env.INSTAGRAM_TOKEN || process.env.META_ADS_TOKEN;
  if (!base) throw new Error("Falta INSTAGRAM_TOKEN o META_ADS_TOKEN");
  const url = new URL(`${API}/${PAGINA}`);
  url.searchParams.set("fields", "access_token");
  const body = await (await fetch(url, { headers: { Authorization: `Bearer ${base}` } })).json();
  if (!body.access_token) throw new Error(`No se pudo obtener el token de la página: ${body.error?.message ?? "sin access_token"}`);
  tokenPaginaCache = body.access_token as string;
  return tokenPaginaCache;
}

export interface PerfilInstagram {
  usuario: string | null;
  /** La persona sigue a @zplash. */
  sigue: boolean;
}

/** Perfil de quien nos escribió. Solo funciona con alguien que ya nos mandó un
 * DM (Meta no deja consultar a cualquiera). */
export async function perfilInstagram(igId: string): Promise<PerfilInstagram> {
  const url = new URL(`${API}/${encodeURIComponent(igId)}`);
  url.searchParams.set("fields", "username,is_user_follow_business");
  const body = await (await fetch(url, { headers: { Authorization: `Bearer ${await tokenPagina()}` } })).json();
  if (body.error) throw new Error(`Perfil de Instagram ${igId}: ${body.error.message}`);
  return { usuario: body.username ?? null, sigue: body.is_user_follow_business === true };
}

export async function enviarDmInstagram(igId: string, texto: string): Promise<void> {
  await enviarDm({ id: igId }, texto);
}

/** Contesta un comentario por mensaje directo. Meta permite uno solo por
 * comentario y hasta 7 días después de hecho. */
export async function responderComentarioPorDm(comentarioId: string, texto: string): Promise<void> {
  await enviarDm({ comment_id: comentarioId }, texto);
}

async function enviarDm(destino: { id: string } | { comment_id: string }, texto: string): Promise<void> {
  const res = await fetch(`${API}/${PAGINA}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await tokenPagina()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: destino, message: { text: texto } }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`DM de Instagram a ${JSON.stringify(destino)}: ${body.error.message}`);
}

export interface ComentarioInstagram {
  id: string;
  /** Cuenta que comentó. */
  autor: string | null;
  texto: string;
}

async function leer<T>(ruta: string): Promise<T> {
  const body = await (await fetch(`${API}/${ruta}`, { headers: { Authorization: `Bearer ${await tokenPagina()}` } })).json();
  if (body.error) throw new Error(`Instagram ${ruta.split("?")[0]}: ${body.error.message}`);
  return body as T;
}

/** Comentarios ajenos hechos desde `desde` en nuestras últimas 10
 * publicaciones y en las que piden "Comenta LAVADO" (hasta 50 atrás: la del
 * sorteo queda tapada por las más nuevas). Meta los entrega de a 50, del más
 * nuevo al más viejo. */
export async function comentariosRecientes(desde: Date): Promise<ComentarioInstagram[]> {
  const pagina = await leer<{ instagram_business_account: { id: string } }>(`${PAGINA}?fields=instagram_business_account`);
  const cuenta = pagina.instagram_business_account.id;
  const { data: publicaciones } = await leer<{ data: { id: string; caption?: string; comments_count?: number }[] }>(
    `${cuenta}/media?fields=id,caption,comments_count&limit=50`
  );

  const recientes: ComentarioInstagram[] = [];
  for (const { id } of publicaciones.filter((p, i) => p.comments_count && (i < 10 || /comenta\W+lavado/i.test(p.caption ?? "")))) {
    try {
      let cursor: string | undefined;
      do {
        const tanda: {
          data: { id: string; text?: string; timestamp: string; from?: { id: string } }[];
          paging?: { next?: string; cursors?: { after?: string } };
        } = await leer(`${id}/comments?fields=id,text,timestamp,from&limit=50${cursor ? `&after=${cursor}` : ""}`);
        const nuevos = tanda.data.filter((c) => new Date(c.timestamp) >= desde);
        recientes.push(
          ...nuevos.filter((c) => c.from?.id !== cuenta).map((c) => ({ id: c.id, autor: c.from?.id ?? null, texto: c.text ?? "" }))
        );
        // Toda la tanda era reciente: puede haber más en la siguiente.
        cursor = nuevos.length === tanda.data.length && tanda.paging?.next ? tanda.paging.cursors?.after : undefined;
      } while (cursor);
    } catch (error) {
      // Una publicación que no se deja leer no frena a las demás.
      console.error("No se pudieron leer los comentarios de Instagram", id, error);
    }
  }
  return recientes;
}
