import "server-only";
import type { TenantDb } from "@/lib/tenant/db";
import { TERMS_MARK, type TermsNoticeKind } from "./messages";
import { sendTermsNotice } from "./terms-notice";

const DAY_MS = 86_400_000;

/** Qué recordatorio toca según los días que lleva detenido el trámite: 24 h → 1, 72 h → 2 (el más avanzado que corresponda). */
export function dueReminder(entryAt: string, now: Date, sent: ReadonlySet<string>): Extract<TermsNoticeKind, "recordatorio1" | "recordatorio2"> | null {
  const age = now.getTime() - new Date(entryAt).getTime();
  const kind = age >= 3 * DAY_MS ? "recordatorio2" : age >= DAY_MS ? "recordatorio1" : null;
  return kind && !sent.has(kind) ? kind : null;
}

/** Recorre los trámites que esperan la aceptación de términos y manda el recordatorio que toque. Devuelve cuántos mandó. */
export async function runTermsReminders(db: TenantDb, tenantId: string, now = new Date()): Promise<number> {
  const { data: cases } = await db.from("reprocann_cases").select("id").eq("status", "consentimiento").limit(200);
  const ids = ((cases ?? []) as { id: string }[]).map((c) => c.id);
  if (!ids.length) return 0;
  const { data: evs } = await db.from("case_events").select("case_id,to_status,message,created_at").in("case_id", ids).eq("to_status", "consentimiento").order("created_at", { ascending: true });
  const entry = new Map<string, string>();
  const sent = new Map<string, Set<string>>();
  for (const e of (evs ?? []) as { case_id: string; message: string | null; created_at: string }[]) {
    if (e.message?.startsWith(TERMS_MARK)) {
      const set = sent.get(e.case_id) ?? new Set<string>();
      set.add(e.message.slice(TERMS_MARK.length));
      sent.set(e.case_id, set);
    } else entry.set(e.case_id, e.created_at); // el último cambio de estado a consentimiento
  }
  let n = 0;
  for (const id of ids) {
    const at = entry.get(id);
    if (!at) continue;
    const kind = dueReminder(at, now, sent.get(id) ?? new Set());
    if (!kind) continue;
    const r = await sendTermsNotice(db, tenantId, id, kind);
    if (r.email || r.whatsapp) n++;
  }
  return n;
}
