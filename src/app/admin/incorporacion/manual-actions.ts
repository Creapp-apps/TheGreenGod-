"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { resolveContactId } from "@/lib/socios/contacts";
import { normalizeDni } from "@/lib/socios/rules";
import { BOARD_STEPS, type OnboardingStep } from "@/lib/incorporacion/steps";

// «+ Nuevo socio»: una persona que el equipo carga a mano entra por el mismo camino que las demás (tarjeta de Incorporación →
// Armar legajo → firmas → Canon pagado). No hay chat: el contacto y la solicitud (lead) se crean acá y la tarjeta queda «En proceso».

export type CrearManualInput = { first_name: string; last_name: string; phone?: string; email?: string; dni?: string };
export type CrearManualResult =
  | { ok: true; cardId: string; existente?: boolean }
  | { ok: false; error: "datos_invalidos" | "ya_socio" | "dni_duplicado" | "error"; message?: string };

const clean = (s: unknown, max = 120) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function crearIncorporacionManual(input: CrearManualInput): Promise<CrearManualResult> {
  const { tenantId } = await requirePermission("socios.editar");
  const first = clean(input.first_name, 60);
  const last = clean(input.last_name, 60);
  const dni = normalizeDni(clean(input.dni, 20));
  const email = clean(input.email, 160).toLowerCase();
  const phone = clean(input.phone, 30);
  if (!first || !last) return { ok: false, error: "datos_invalidos", message: "Ingresá nombre y apellido." };
  if (dni && (dni.length < 6 || dni.length > 9)) return { ok: false, error: "datos_invalidos", message: "El DNI no parece válido." };
  if (email && !EMAIL.test(email)) return { ok: false, error: "datos_invalidos", message: "El email no parece válido." };

  const db = getTenantDb(tenantId);
  if (dni) {
    const { data: dup } = await db.from("members").select("id").eq("dni", dni).maybeSingle();
    if (dup) return { ok: false, error: "dni_duplicado" };
  }
  const c = await resolveContactId(db, { email: email || null, phone: phone || null, display: `${first} ${last}` });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  const contactId = c.contactId;

  const { data: member } = await db.from("members").select("id").eq("contact_id", contactId).maybeSingle();
  if (member) return { ok: false, error: "ya_socio" };

  // Si esa persona ya tiene una tarjeta, se abre esa (y se reabre si la habían descartado): no se duplica.
  const { data: leads } = await db.from("leads").select("id").eq("contact_id", contactId);
  const leadIds = ((leads ?? []) as { id: string }[]).map((l) => l.id);
  const now = new Date().toISOString();
  if (leadIds.length) {
    const { data: cards } = await db.from("member_onboarding").select("id,step").in("lead_id", leadIds);
    const list = (cards ?? []) as { id: string; step: OnboardingStep }[];
    const open = list.find((x) => BOARD_STEPS.includes(x.step));
    if (open) return { ok: true, cardId: open.id, existente: true };
    const closed = list[0];
    if (closed) {
      const { error } = await db.from("member_onboarding").update({ step: "en_proceso", step_changed_at: now, due_at: null } as never).eq("id", closed.id);
      if (error) return { ok: false, error: "error" };
      revalidatePath("/admin/incorporacion");
      return { ok: true, cardId: closed.id, existente: true };
    }
  }

  const { data: lead, error: le } = await db
    .from("leads")
    .insert({ contact_id: contactId, channel_source: "panel", ...(dni ? { dni } : {}) } as never)
    .select("id")
    .single();
  const leadId = (lead as { id: string } | null)?.id;
  if (le || !leadId) {
    console.error("[incorporacion] carga manual: no se pudo crear la solicitud", le);
    return { ok: false, error: "error" };
  }
  const { data: card, error: ce } = await db.from("member_onboarding").insert({ lead_id: leadId, step: "en_proceso", step_changed_at: now } as never).select("id").single();
  const cardId = (card as { id: string } | null)?.id;
  if (ce || !cardId) {
    console.error("[incorporacion] carga manual: no se pudo crear la tarjeta", ce);
    await db.from("leads").delete().eq("id", leadId);
    return { ok: false, error: "error" };
  }
  revalidatePath("/admin/incorporacion");
  revalidatePath("/admin/leads");
  return { ok: true, cardId };
}
