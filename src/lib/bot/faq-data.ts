import type { TenantDb } from "@/lib/tenant/db";
import { parsePlans, PLANS_SETTINGS_KEY } from "@/lib/paciente/plans";
import { INCORPORACION_PLAN_KEY, parsePlan } from "@/lib/incorporacion/plan";
import { BOT_FAQ_EXTRA_KEY, BOT_FAQ_KEY, DOCTOR_PUBLIC_COLUMNS, parseBotFaq, parseBotFaqExtra, resolveFaq, type DoctorRow, type ResolvedFaq } from "./faq-config";

/**
 * Respuestas por ONG para el bot: lo cargado en Ajustes + los médicos activos (solo columnas públicas).
 * Ante cualquier falla devuelve `{}`: el bot responde con el texto genérico y nunca se cae por esto.
 */
export async function loadBotFaq(db: TenantDb): Promise<ResolvedFaq> {
  try {
    const [settings, plan, doctors, extra, planes] = await Promise.all([
      db.from("business_settings").select("value").eq("key", BOT_FAQ_KEY).maybeSingle(),
      db.from("business_settings").select("value").eq("key", INCORPORACION_PLAN_KEY).maybeSingle(),
      db.from("doctors").select(DOCTOR_PUBLIC_COLUMNS).eq("active", true).order("full_name").limit(20),
      // Respuestas propias: si esta lectura falla no hay extras, sin tirar abajo el resto.
      Promise.resolve(db.from("business_settings").select("value").eq("key", BOT_FAQ_EXTRA_KEY).maybeSingle()).catch(() => null),
      // Las membresías (Ajustes → Planes): solo nombre, gramos y cuota, no hace falta resolver genéticas.
      Promise.resolve(db.from("business_settings").select("value").eq("key", PLANS_SETTINGS_KEY).maybeSingle()).catch(() => null),
    ]);
    return resolveFaq(parseBotFaq(settings.data?.value), (doctors.data ?? []) as unknown as DoctorRow[], parsePlan(plan.data?.value), parseBotFaqExtra(extra?.data?.value), parsePlans(planes?.data?.value));
  } catch (e) {
    console.error("[bot] loadBotFaq falló", e);
    return {};
  }
}
