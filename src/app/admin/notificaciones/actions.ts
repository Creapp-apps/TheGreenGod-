"use server";

import { requireStaff } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { parsePrefs, pushKindsFor, PUSH_KINDS, type PushKind, type PushPrefs } from "@/lib/push/kinds";
import { loadSubs, saveSubs, type PushSub } from "@/lib/push/store";
import { pushConfigured, sendToSub } from "@/lib/push/send";

export type PushState = { configured: boolean; kinds: PushKind[]; prefs: PushPrefs | null };
type Result = { ok: boolean; error?: string };

const ENDPOINT_OK = (v: unknown): v is string => typeof v === "string" && v.startsWith("https://") && v.length <= 1000;

/** Estado de ESTE dispositivo: qué avisos le tocan al rol y cuáles tiene activados. */
export async function getPushState(endpoint: string | null): Promise<PushState> {
  const me = await requireStaff();
  const kinds = pushKindsFor(me.role);
  let prefs: PushPrefs | null = null;
  if (endpoint && ENDPOINT_OK(endpoint)) {
    const mine = (await loadSubs(getTenantDb(me.tenantId))).find((s) => s.endpoint === endpoint && s.userId === me.id);
    prefs = mine?.prefs ?? null;
  }
  return { configured: pushConfigured(), kinds, prefs };
}

/** Activa los avisos en este dispositivo (o actualiza las preferencias). Solo se guardan los tipos que le tocan al rol. */
export async function savePushSubscription(input: { endpoint: string; p256dh: string; auth: string }, prefsIn: PushPrefs): Promise<Result> {
  const me = await requireStaff();
  if (!pushConfigured()) return { ok: false, error: "no_configurado" };
  if (!ENDPOINT_OK(input.endpoint) || !input.p256dh || input.p256dh.length > 200 || !input.auth || input.auth.length > 100) return { ok: false, error: "datos_invalidos" };
  const allowed = new Set(pushKindsFor(me.role));
  const parsed = parsePrefs(prefsIn);
  const prefs = Object.fromEntries(PUSH_KINDS.map((k) => [k, allowed.has(k) && parsed[k]])) as PushPrefs;
  const db = getTenantDb(me.tenantId);
  const subs = await loadSubs(db);
  // Un mismo dispositivo = un solo registro: si otra persona inicia sesión en él, pasa a ser suyo.
  const next: PushSub[] = [...subs.filter((s) => s.endpoint !== input.endpoint), { userId: me.id, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth, prefs }];
  return (await saveSubs(db, next)) ? { ok: true } : { ok: false, error: "error_guardar" };
}

/** Desactiva los avisos en este dispositivo. */
export async function removePushSubscription(endpoint: string): Promise<Result> {
  const me = await requireStaff();
  if (!ENDPOINT_OK(endpoint)) return { ok: false, error: "datos_invalidos" };
  const db = getTenantDb(me.tenantId);
  const subs = await loadSubs(db);
  const rest = subs.filter((s) => !(s.endpoint === endpoint && s.userId === me.id));
  if (rest.length === subs.length) return { ok: true };
  return (await saveSubs(db, rest)) ? { ok: true } : { ok: false, error: "error_guardar" };
}

/** Aviso de prueba solo a este dispositivo. */
export async function sendTestPush(endpoint: string): Promise<Result> {
  const me = await requireStaff();
  if (!ENDPOINT_OK(endpoint)) return { ok: false, error: "datos_invalidos" };
  const sub = (await loadSubs(getTenantDb(me.tenantId))).find((s) => s.endpoint === endpoint && s.userId === me.id);
  if (!sub) return { ok: false, error: "no_activado" };
  const r = await sendToSub(sub, { title: "Notificaciones activadas", body: "Así vas a ver los avisos en este dispositivo.", url: "/admin/notificaciones", tag: "test" });
  return r === "ok" ? { ok: true } : { ok: false, error: r === "gone" ? "dispositivo_vencido" : "error_envio" };
}
