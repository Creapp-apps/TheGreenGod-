import type { TenantDb } from "@/lib/tenant/db";
import { INCORPORACION_PLAN_KEY, parsePlan } from "@/lib/incorporacion/plan";
import { BOT_FAQ_KEY, DOCTOR_PUBLIC_COLUMNS, parseBotFaq, resolveFaq, type DoctorRow, type ResolvedFaq } from "./faq-config";

/**
 * Respuestas por ONG para el bot: lo cargado en Ajustes + los médicos activos (solo columnas públicas).
 * Ante cualquier falla devuelve `{}`: el bot responde con el texto genérico y nunca se cae por esto.
 */
export async function loadBotFaq(db: TenantDb): Promise<ResolvedFaq> {
  try {
    const [settings, plan, doctors] = await Promise.all([
      db.from("business_settings").select("value").eq("key", BOT_FAQ_KEY).maybeSingle(),
      db.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle(),
      db.from("doctors").select(DOCTOR_PUBLIC_COLUMNS).eq("active", true).order("full_name").limit(20),
    ]);
    return resolveFaq(parseBotFaq(settings.data?.value), (doctors.data ?? []) as unknown as DoctorRow[], parsePlan(plan.data?.value));
  } catch (e) {
    console.error("[bot] loadBotFaq falló", e);
    return {};
  }
}
