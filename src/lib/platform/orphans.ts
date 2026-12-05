import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import { raiseAlert } from "./alerts";

// Usuarios de Auth huérfanos: existen en auth.users pero no tienen fila en tenant_users ni en platform_admins (un alta
// o una creación de usuario que se cortó a la mitad). No bloquean nada, pero ocupan el email-alias y ensucian Auth.
// Solo se LISTAN (nunca se borran solos): el runbook explica cómo revisarlos y limpiarlos a mano.

/** Un usuario recién creado todavía puede estar en medio de su alta: solo cuentan los de más de una hora. */
export const ORPHAN_MIN_AGE_MS = 60 * 60_000;
const PER_PAGE = 1000;
const MAX_PAGES = 20; // 20.000 usuarios de Auth: de sobra para el piloto; más allá se corta y se avisa (auth_orphans_truncated)
const IN_BATCH = 200;

export type AuthOrphan = { authUserId: string; createdAt: string };
export type OrphanScan = { orphans: AuthOrphan[]; /** true si había más usuarios de Auth que MAX_PAGES: el conteo es parcial. */ truncated: boolean };

export async function findAuthOrphans(opts: { now?: number } = {}): Promise<AuthOrphan[]> {
  return (await scanAuthOrphans(opts)).orphans;
}

/** Igual que findAuthOrphans, pero informa si el recorrido se cortó por el tope de páginas (nunca un conteo parcial en silencio). */
export async function scanAuthOrphans(opts: { now?: number } = {}): Promise<OrphanScan> {
  let truncated = false;
  const db = createPlatformClient();
  const cutoff = (opts.now ?? Date.now()) - ORPHAN_MIN_AGE_MS;
  const old: AuthOrphan[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) throw new Error("orphans_failed");
    const users = data?.users ?? [];
    for (const u of users) {
      if (new Date(u.created_at).getTime() <= cutoff) old.push({ authUserId: u.id, createdAt: u.created_at });
    }
    if (users.length < PER_PAGE) break;
    if (page === MAX_PAGES) truncated = true; // la última página vino llena: puede haber más
  }
  const known = new Set<string>();
  for (let i = 0; i < old.length; i += IN_BATCH) {
    const ids = old.slice(i, i + IN_BATCH).map((o) => o.authUserId);
    const [tu, pa] = await Promise.all([
      db.from("tenant_users").select("auth_user_id").in("auth_user_id", ids),
      db.from("platform_admins").select("auth_user_id").in("auth_user_id", ids),
    ]);
    if (tu.error || pa.error) throw new Error("orphans_failed");
    for (const r of [...(tu.data ?? []), ...(pa.data ?? [])]) known.add(String(r.auth_user_id));
  }
  return { orphans: old.filter((o) => !known.has(o.authUserId)), truncated };
}

/** Día de hoy en Buenos Aires: una alerta por día mientras haya huérfanos. */
const day = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());

/** Levanta la alerta `auth_orphans` con el conteo (sin ids) si hay huérfanos. Devuelve el conteo. Lanza si no pudo mirar. */
export async function reportAuthOrphans(): Promise<number> {
  const { orphans, truncated } = await scanAuthOrphans();
  if (orphans.length > 0) {
    await raiseAlert({ kind: "auth_orphans", severity: "warning", dedupeKey: `auth_orphans:${day()}`, meta: { count: orphans.length, partial: truncated } });
  }
  if (truncated) {
    // más usuarios de Auth que los que se revisan: el conteo es parcial y hay que revisar a mano
    await raiseAlert({ kind: "auth_orphans_truncated", severity: "warning", dedupeKey: `auth_orphans_truncated:${day()}`, meta: { scanned_max: MAX_PAGES * PER_PAGE } });
  }
  return orphans.length;
}
