import "server-only";
import type { TenantDb } from "@/lib/tenant/db";
import { daysBetween } from "./logic";

export type ControlDue = { key: string; name: string; doctorId: string | null; memberId: string | null; date: string; daysLeft: number };

type EvoRow = { member_id: string; doctor_id: string | null; next_follow_up_on: string | null };
type MemberRow = { id: string; first_name: string; last_name: string };
type ApptRow = { doctor_id: string | null; contact_id: string; member_id: string | null; consultation: { controlOn?: unknown } | null };

/**
 * Controles que vencen dentro de `withinDays` días (o ya vencieron, con `daysLeft` negativo si `includeOverdue`).
 * Dos fuentes: el control vigente de cada socio (su evolución clínica más reciente) y el «próximo control» fijado al
 * finalizar la consulta inicial de quien todavía no tiene evoluciones. Mejor esfuerzo: si una consulta falla, esa fuente queda vacía.
 */
export async function listControlsDue(db: TenantDb, today: string, withinDays: number, opts: { includeOverdue?: boolean } = {}): Promise<ControlDue[]> {
  const out: ControlDue[] = [];
  const keep = (date: string) => {
    const daysLeft = daysBetween(today, date);
    return daysLeft <= withinDays && (opts.includeOverdue || daysLeft >= 0) ? daysLeft : null;
  };

  const { data: evo } = await db
    .from("clinical_evolutions")
    .select("member_id,doctor_id,next_follow_up_on")
    .order("evolved_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(2000);
  const latest = new Map<string, EvoRow>();
  for (const e of (evo ?? []) as EvoRow[]) if (!latest.has(e.member_id)) latest.set(e.member_id, e);

  const memberIds = [...latest.keys()];
  const { data: mem } = memberIds.length ? await db.from("members").select("id,first_name,last_name").in("id", memberIds) : { data: [] };
  const names = new Map(((mem ?? []) as MemberRow[]).map((m) => [m.id, `${m.last_name}, ${m.first_name}`]));
  for (const e of latest.values()) {
    if (!e.next_follow_up_on) continue;
    const daysLeft = keep(e.next_follow_up_on);
    if (daysLeft === null) continue;
    out.push({ key: `m:${e.member_id}`, name: names.get(e.member_id) ?? "Paciente", doctorId: e.doctor_id, memberId: e.member_id, date: e.next_follow_up_on, daysLeft });
  }

  const { data: appts } = await db
    .from("appointments")
    .select("doctor_id,contact_id,member_id,consultation")
    .eq("status", "atendido")
    .not("consultation", "is", null)
    .order("starts_at", { ascending: false })
    .limit(1000);
  const seen = new Set<string>();
  const pending: { a: ApptRow; date: string; daysLeft: number }[] = [];
  for (const a of (appts ?? []) as unknown as ApptRow[]) {
    const date = typeof a.consultation?.controlOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.consultation.controlOn) ? a.consultation.controlOn : null;
    if (!date || seen.has(a.contact_id)) continue;
    seen.add(a.contact_id); // vale el control de la consulta más reciente de la persona
    if (a.member_id && latest.has(a.member_id)) continue; // quien ya tiene evoluciones se rige por ellas
    const daysLeft = keep(date);
    if (daysLeft !== null) pending.push({ a, date, daysLeft });
  }
  if (pending.length) {
    const { data: contacts } = await db.from("contacts").select("id,display_name").in("id", pending.map((p) => p.a.contact_id));
    const cn = new Map(((contacts ?? []) as { id: string; display_name: string | null }[]).map((c) => [c.id, c.display_name]));
    for (const { a, date, daysLeft } of pending) out.push({ key: `c:${a.contact_id}`, name: cn.get(a.contact_id) || "Paciente", doctorId: a.doctor_id, memberId: a.member_id, date, daysLeft });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
