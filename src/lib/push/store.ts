import "server-only";
import type { TenantDb } from "@/lib/tenant/db";
import { parsePrefs, type PushPrefs } from "./kinds";

// Dispositivos con avisos activados, por ONG. Viven en business_settings (key `push_subs`): una entrada por dispositivo,
// con las preferencias de ESA persona en ESE dispositivo. El rol y la ficha de médico no se guardan: se leen del perfil al enviar.
export const PUSH_SUBS_KEY = "push_subs";
const MAX_SUBS = 300;

export type PushSub = { userId: string; endpoint: string; p256dh: string; auth: string; prefs: PushPrefs };

const str = (v: unknown, max: number): string => (typeof v === "string" && v.length > 0 && v.length <= max ? v : "");

export function parseSubs(raw: unknown): PushSub[] {
  const list = raw && typeof raw === "object" ? (raw as { items?: unknown }).items : null;
  if (!Array.isArray(list)) return [];
  const out: PushSub[] = [];
  for (const it of list) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const userId = str(o.userId, 64), endpoint = str(o.endpoint, 1000), p256dh = str(o.p256dh, 200), auth = str(o.auth, 100);
    if (userId && endpoint.startsWith("https://") && p256dh && auth) out.push({ userId, endpoint, p256dh, auth, prefs: parsePrefs(o.prefs) });
  }
  return out;
}

type Db = Pick<TenantDb, "from" | "tenantId">;

export async function loadSubs(db: Db): Promise<PushSub[]> {
  const { data } = await db.from("business_settings").select("value").eq("key", PUSH_SUBS_KEY).maybeSingle();
  return parseSubs(data?.value);
}

export async function saveSubs(db: Db, subs: PushSub[]): Promise<boolean> {
  const { error } = await db
    .from("business_settings")
    .upsert({ tenant_id: db.tenantId, key: PUSH_SUBS_KEY, value: { items: subs.slice(-MAX_SUBS) }, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  return !error;
}
