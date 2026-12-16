import type { TenantDb } from "@/lib/tenant/db";
import { BOARD_STEPS } from "./steps";

type Db = Pick<TenantDb, "from">;
export type ReviewCardResult = "creada" | "movida" | "ya_en_revision" | "ya_es_socio" | "sin_cambios";

/**
 * El médico confirmó el turno (viendo su billetera): la persona entra al tablero de Incorporación en «En revisión médica».
 * - Ya es socia (en cualquier estado): no se toca nada.
 * - Tiene una tarjeta abierta en «En proceso» (p. ej. firmó la declaración jurada antes): pasa a «En revisión médica».
 * - Ya está en revisión médica: no cambia.
 * - No tiene tarjeta abierta: se crea directamente en «En revisión médica» (sobre su lead más reciente, o uno nuevo).
 * Mejor esfuerzo: el llamador no debe fallar la confirmación del turno si esto falla.
 */
export async function ensureReviewCard(db: Db, contactId: string): Promise<ReviewCardResult> {
  const { data: member } = await db.from("members").select("id").eq("contact_id", contactId).maybeSingle();
  if (member) return "ya_es_socio";

  const { data: leadRows } = await db.from("leads").select("id").eq("contact_id", contactId).order("created_at", { ascending: false });
  const leadIds = ((leadRows ?? []) as { id: string }[]).map((l) => l.id);

  if (leadIds.length > 0) {
    const { data: cardRows } = await db.from("member_onboarding").select("id,step,lead_id").in("lead_id", leadIds);
    const open = ((cardRows ?? []) as { id: string; step: string }[]).filter((c) => (BOARD_STEPS as readonly string[]).includes(c.step));
    if (open.some((c) => c.step === "en_revision_medica")) return "ya_en_revision";
    const inProcess = open.find((c) => c.step === "en_proceso");
    if (inProcess) {
      const { error } = await db
        .from("member_onboarding")
        .update({ step: "en_revision_medica", step_changed_at: new Date().toISOString() } as never)
        .eq("id", inProcess.id);
      return error ? "sin_cambios" : "movida";
    }
  }

  let leadId = leadIds[0];
  if (!leadId) {
    const { data: created, error } = await db
      .from("leads")
      .insert({ contact_id: contactId, channel_source: "web", notes: "Turno confirmado por el médico" })
      .select("id")
      .single();
    if (error || !created) return "sin_cambios";
    leadId = (created as { id: string }).id;
  }
  const { error } = await db.from("member_onboarding").insert({ lead_id: leadId, step: "en_revision_medica", step_changed_at: new Date().toISOString() } as never);
  return error ? "sin_cambios" : "creada";
}
