"use server";

import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { getTenantDb } from "@/lib/tenant/db";
import {
  BOT_FAQ_EXTRA_KEY, BOT_FAQ_KEY, BOT_FAQ_LIMITS, parseBotFaq, parseBotFaqExtra, requiredFaqKeys, validateBotFaqExtra, type BotFaqConfig, type BotFaqExtra,
} from "@/lib/bot/faq-config";

export async function getBotFaq(): Promise<BotFaqConfig> {
  await requirePermission("ajustes");
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("business_settings").select("value").eq("key", BOT_FAQ_KEY).maybeSingle();
  if (error) console.error("[ajustes] getBotFaq falló", error);
  return parseBotFaq(data?.value);
}

export async function saveBotFaq(input: BotFaqConfig): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }> {
  const { tenantId } = await requirePermission("ajustes");

  // parseBotFaq descarta en silencio lo que pasa el límite: acá se avisa en vez de perder el texto.
  const fieldErrors: Record<string, string> = {};
  for (const k of requiredFaqKeys({ gestion_cobra: input.gestion_cobra !== false })) {
    if (!(input[k] ?? "").trim()) fieldErrors[k] = "Este dato es obligatorio: el bot lo usa para responder.";
  }
  for (const k of ["consulta", "gestion", "cuota", "plazo"] as const) {
    if (!fieldErrors[k] && (input[k] ?? "").trim().length > BOT_FAQ_LIMITS.valor) fieldErrors[k] = `Hasta ${BOT_FAQ_LIMITS.valor} caracteres.`;
  }
  for (const k of ["valores", "confianza", "dispensa"] as const) {
    if (!fieldErrors[k] && (input[k] ?? "").trim().length > BOT_FAQ_LIMITS.texto) fieldErrors[k] = `Hasta ${BOT_FAQ_LIMITS.texto} caracteres.`;
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, error: "datos_invalidos", fieldErrors };

  const value = parseBotFaq(input);
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: BOT_FAQ_KEY, value, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[ajustes] saveBotFaq falló", error);
    return { ok: false, error: "error_guardar" };
  }
  return { ok: true };
}

export async function getBotFaqExtra(): Promise<BotFaqExtra[]> {
  await requirePermission("ajustes");
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("business_settings").select("value").eq("key", BOT_FAQ_EXTRA_KEY).maybeSingle();
  if (error) console.error("[ajustes] getBotFaqExtra falló", error);
  return parseBotFaqExtra(data?.value);
}

/** Respuestas propias del bot: opcionales; las filas vacías se ignoran y guardar una lista vacía las borra todas. */
export async function saveBotFaqExtra(input: BotFaqExtra[]): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }> {
  const { tenantId } = await requirePermission("ajustes");
  const { items, fieldErrors } = validateBotFaqExtra(input);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, error: "datos_invalidos", fieldErrors };

  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: BOT_FAQ_EXTRA_KEY, value: { items }, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[ajustes] saveBotFaqExtra falló", error);
    return { ok: false, error: "error_guardar" };
  }
  return { ok: true };
}
