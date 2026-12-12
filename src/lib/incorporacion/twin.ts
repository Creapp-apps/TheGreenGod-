import type { TenantDb } from "@/lib/tenant/db";

type Db = Pick<TenantDb, "from">;

/** El mismo teléfono puede estar guardado con o sin «+» (el chat de WhatsApp lo trae sin «+»). */
export function phoneVariants(phone: string | null | undefined): string[] {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 8 ? [d, `+${d}`] : [];
}

export type TwinLead = { id: string; contact_id: string | null; dj_firmada_at: string | null; dni: string | null; created_at: string };

/**
 * «Gemela» de una solicitud: otra solicitud de la MISMA persona (mismo teléfono o email) que ya trae el trámite hecho
 * (declaración jurada firmada o DNI cargado). Pasa cuando completó el trámite online y después escribió por WhatsApp:
 * cada camino creó su propia solicitud y la del chat quedó vacía. Devuelve la más completa, o null si no hay.
 */
export async function findTwinLead(
  db: Db,
  who: { leadId?: string | null; contactId?: string | null; phones?: (string | null | undefined)[]; emails?: (string | null | undefined)[] },
): Promise<TwinLead | null> {
  const phones = [...new Set((who.phones ?? []).flatMap(phoneVariants))];
  const emails = [...new Set((who.emails ?? []).map((e) => e?.trim().toLowerCase()).filter((e): e is string => !!e))];
  if (!phones.length && !emails.length) return null;
  const ids = new Set<string>();
  const [byPhone, byEmail] = await Promise.all([
    phones.length ? db.from("contacts").select("id").in("phone", phones) : Promise.resolve({ data: [] as { id: string }[] }),
    emails.length ? db.from("contacts").select("id").in("email", emails) : Promise.resolve({ data: [] as { id: string }[] }),
  ]);
  for (const c of [...((byPhone.data ?? []) as { id: string }[]), ...((byEmail.data ?? []) as { id: string }[])]) ids.add(c.id);
  if (who.contactId) ids.delete(who.contactId);
  if (!ids.size) return null;
  const { data } = await db.from("leads").select("id,contact_id,dj_firmada_at,dni,created_at").in("contact_id", [...ids]).order("created_at", { ascending: false }).limit(20);
  const rows = ((data ?? []) as TwinLead[]).filter((l) => l.id !== who.leadId && (l.dj_firmada_at || l.dni));
  rows.sort((a, b) => Number(!!b.dj_firmada_at) - Number(!!a.dj_firmada_at));
  return rows[0] ?? null;
}
