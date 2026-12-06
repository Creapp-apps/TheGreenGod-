import type { MetaCreds } from "@/lib/integrations/meta";
import { GRAPH_BASE } from "./send";

export type IgProfile = { name: string | null; username: string | null };

type Participant = { id?: string; username?: string; name?: string };

/**
 * Nombre y @usuario de quien escribe por Instagram (el webhook solo trae el ID numérico).
 * 1) Perfil directo del IGSID (name, username). Con un token de usuario del sistema Meta lo rechaza
 *    («The page is not linked to an Instagram account»), así que:
 * 2) respaldo: los participantes de las conversaciones de la cuenta (`/{ig}/conversations`), que sí traen
 *    el @usuario con instagram_basic + instagram_manage_messages. Se busca el IGSID entre las más recientes.
 * Mejor esfuerzo: si todo falla devuelve null y la bandeja sigue mostrando el ID.
 */
export async function fetchIgProfile(creds: MetaCreds, igsid: string): Promise<IgProfile | null> {
  if (!creds.graphToken) return null;
  const get = async (url: URL): Promise<unknown> => {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${creds.graphToken}` } });
      return res.ok ? await res.json().catch(() => null) : null;
    } catch {
      return null;
    }
  };

  const direct = new URL(`${GRAPH_BASE}/${encodeURIComponent(igsid)}`);
  direct.searchParams.set("fields", "name,username");
  const j = (await get(direct)) as { name?: string; username?: string } | null;
  if (j && (j.name || j.username)) return { name: j.name ?? null, username: j.username ?? null };

  if (!creds.igUserId) return null;
  const list = new URL(`${GRAPH_BASE}/${encodeURIComponent(creds.igUserId)}/conversations`);
  list.searchParams.set("platform", "instagram");
  list.searchParams.set("fields", "participants");
  list.searchParams.set("limit", "50");
  const body = (await get(list)) as { data?: { participants?: { data?: Participant[] } }[] } | null;
  for (const conv of body?.data ?? []) {
    const p = conv.participants?.data?.find((x) => x.id === igsid);
    if (p && (p.username || p.name)) return { name: p.name ?? null, username: p.username ?? null };
  }
  return null;
}
