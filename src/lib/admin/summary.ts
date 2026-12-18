import { MEMBER_STATUSES_VISIBLE } from "@/lib/socios/types";
import type { createServerClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createServerClient>>;

const WEB_SOURCES = ["web", "asociacion", "consulta"];

export type NavCounts = {
  /** Formularios web nuevos + conversaciones con mensajes sin leer. */
  bandeja: number;
  /** Solicitudes de turno a verificar: siguen contando hasta que se confirman o cancelan, aunque la fecha ya haya pasado. */
  turnos: number;
  /** Expedientes nuevos, sin avanzar. */
  expedientes: number;
};

// Conteos livianos (head + count exacto) para los badges del menú. Corren con el usuario
// logueado, así que RLS decide qué ve. Si una consulta falla, ese badge queda en 0.
export async function getNavCounts(db: Db): Promise<NavCounts & { leadsNuevos: number; sinLeer: number }> {
  const [leads, convs, turnos, exps] = await Promise.all([
    db.from("leads").select("id", { count: "exact", head: true }).in("channel_source", WEB_SOURCES).eq("status", "nuevo"),
    db.from("conversations").select("id", { count: "exact", head: true }).gt("unread", 0),
    db.from("appointments").select("id", { count: "exact", head: true }).eq("status", "pendiente_pago"),
    db.from("reprocann_cases").select("id", { count: "exact", head: true }).eq("status", "nuevo"),
  ]);
  const leadsNuevos = leads.count ?? 0;
  const sinLeer = convs.count ?? 0;
  return {
    bandeja: leadsNuevos + sinLeer,
    turnos: turnos.count ?? 0,
    expedientes: exps.count ?? 0,
    leadsNuevos,
    sinLeer,
  };
}

export type DashboardData = {
  counts: Awaited<ReturnType<typeof getNavCounts>>;
  leads: { id: string; name: string; channel: string; at: string }[];
  convs: { id: string; name: string; channel: string; preview: string | null; unread: number; at: string | null }[];
  appointments: { id: string; start: string; status: string; doctor: string; patient: string }[];
  turnosHoy: number;
  expiring: { id: string; name: string; expires: string }[];
  socios: number;
};

type Embed<T> = T | T[] | null;
const one = <T,>(v: Embed<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

// Todo lo que muestra el Panorama, en una sola tanda de consultas en paralelo.
export async function getDashboard(db: Db, tz: string): Promise<DashboardData> {
  const now = new Date();
  const nowIso = now.toISOString();
  const in7 = new Date(now.getTime() + 7 * 86_400_000).toISOString();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const in30 = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(now.getTime() + 30 * 86_400_000));

  const [counts, leads, convs, appts, exps, socios] = await Promise.all([
    getNavCounts(db),
    db
      .from("leads")
      .select("id,channel_source,created_at,contacts(display_name)")
      .in("channel_source", WEB_SOURCES)
      .eq("status", "nuevo")
      .order("created_at", { ascending: false })
      .limit(5),
    db
      .from("conversations")
      .select("id,channel,contact_name,contact_handle,last_message_preview,last_message_at,unread")
      .gt("unread", 0)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(5),
    db
      .from("appointments")
      .select("id,starts_at,status,doctors(full_name),contacts(display_name)")
      .in("status", ["pendiente_pago", "confirmado"])
      .gte("starts_at", nowIso)
      .lte("starts_at", in7)
      .order("starts_at", { ascending: true })
      .limit(8),
    db
      .from("reprocann_cases")
      .select("id,expires_at,contacts(display_name)")
      .eq("status", "aprobado")
      .gte("expires_at", today)
      .lte("expires_at", in30)
      .order("expires_at", { ascending: true })
      .limit(5),
    db.from("members").select("id", { count: "exact", head: true }).in("status", [...MEMBER_STATUSES_VISIBLE]),
  ]);

  const fmtDay = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  type LeadRow = { id: string; channel_source: string; created_at: string; contacts: Embed<{ display_name: string | null }> };
  type ConvRow = { id: string; channel: string; contact_name: string | null; contact_handle: string | null; last_message_preview: string | null; last_message_at: string | null; unread: number };
  type ApptRow = { id: string; starts_at: string; status: string; doctors: Embed<{ full_name: string }>; contacts: Embed<{ display_name: string | null }> };
  type ExpRow = { id: string; expires_at: string; contacts: Embed<{ display_name: string | null }> };

  const apptRows = (appts.data ?? []) as unknown as ApptRow[];
  return {
    counts,
    leads: ((leads.data ?? []) as unknown as LeadRow[]).map((l) => ({
      id: l.id,
      name: one(l.contacts)?.display_name || "Sin nombre",
      channel: l.channel_source,
      at: l.created_at,
    })),
    convs: ((convs.data ?? []) as unknown as ConvRow[]).map((c) => ({
      id: c.id,
      name: c.contact_name || c.contact_handle || "Contacto",
      channel: c.channel,
      preview: c.last_message_preview,
      unread: c.unread,
      at: c.last_message_at,
    })),
    appointments: apptRows.map((a) => ({
      id: a.id,
      start: a.starts_at,
      status: a.status,
      doctor: one(a.doctors)?.full_name ?? "—",
      patient: one(a.contacts)?.display_name || "Sin nombre",
    })),
    turnosHoy: apptRows.filter((a) => fmtDay.format(new Date(a.starts_at)) === today).length,
    expiring: ((exps.data ?? []) as unknown as ExpRow[]).map((e) => ({
      id: e.id,
      name: one(e.contacts)?.display_name || "Sin nombre",
      expires: e.expires_at,
    })),
    socios: socios.count ?? 0,
  };
}
