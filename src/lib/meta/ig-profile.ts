import type { MetaCreds } from "@/lib/integrations/meta";
import { GRAPH_BASE } from "./send";

export type IgProfile = { name: string | null; username: string | null };

/**
 * Nombre y @usuario de quien escribe por Instagram (el webhook solo trae el ID numérico).
 * Mejor esfuerzo: si Meta lo rechaza (permisos) o falla la red, devuelve null y la bandeja
 * sigue mostrando el ID.
 */
export async function fetchIgProfile(creds: MetaCreds, igsid: string): Promise<IgProfile | null> {
  if (!creds.graphToken) return null;
  try {
    const url = new URL(`${GRAPH_BASE}/${encodeURIComponent(igsid)}`);
    url.searchParams.set("fields", "name,username");
    const res = await fetch(url, { headers: { Authorization: `Bearer ${creds.graphToken}` } });
    if (!res.ok) return null;
    const j = (await res.json().catch(() => null)) as { name?: string; username?: string } | null;
    if (!j || (!j.name && !j.username)) return null;
    return { name: j.name ?? null, username: j.username ?? null };
  } catch {
    return null;
  }
}
