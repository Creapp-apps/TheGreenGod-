import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isRateLimited } from "./anti-abuso";

const RATE_WINDOW_MS = 60 * 60 * 1000;
const IP_LIMIT = 10;
const IDENTITY_LIMIT = 3;

/** true = limitado. Si no, registra el intento en public_submissions. */
export async function rateLimit(
  kind: string,
  ipHash: string | null,
  identityHash: string | null,
): Promise<boolean> {
  const db = createAdminClient();
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const count = async (col: "ip_hash" | "identity_hash", val: string) => {
    const { count: n } = await db
      .from("public_submissions")
      .select("id", { count: "exact", head: true })
      .eq("kind", kind)
      .eq(col, val)
      .gte("created_at", since);
    return n ?? 0;
  };
  const [ipN, idN] = await Promise.all([
    ipHash ? count("ip_hash", ipHash) : 0,
    identityHash ? count("identity_hash", identityHash) : 0,
  ]);
  if (isRateLimited(ipN, IP_LIMIT) || isRateLimited(idN, IDENTITY_LIMIT)) return true;
  await db.from("public_submissions").insert({ kind, ip_hash: ipHash, identity_hash: identityHash });
  return false;
}
