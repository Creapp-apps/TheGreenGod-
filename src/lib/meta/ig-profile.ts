import { GRAPH_BASE, META_GRAPH_TOKEN } from "./config";

export type IgProfile = { name: string | null; username: string | null };

/**
 * Nombre y @usuario de quien escribe por Instagram (el webhook solo trae el ID numérico).
 * Mejor esfuerzo: si Meta lo rechaza (permisos) o falla la red, devuelve null y la bandeja
 * sigue mostrando el ID.
 */
export async function fetchIgProfile(igsid: string): Promise<IgProfile | null> {
  if (!META_GRAPH_TOKEN) return null;
  try {
    const url = new URL(`${GRAPH_BASE}/${encodeURIComponent(igsid)}`);
    url.searchParams.set("fields", "name,username");
    const res = await fetch(url, { headers: { Authorization: `Bearer ${META_GRAPH_TOKEN}` } });
    if (!res.ok) return null;
    const j = (await res.json().catch(() => null)) as { name?: string; username?: string } | null;
    if (!j || (!j.name && !j.username)) return null;
    return { name: j.name ?? null, username: j.username ?? null };
  } catch {
    return null;
  }
}
