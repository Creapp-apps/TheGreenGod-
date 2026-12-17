import { getBrandingForTenant } from "@/lib/brand/branding";
import { countMissingBrandAssets } from "@/lib/brand/missing-assets";
import { sumAjustesPending, type AjustesPending } from "./ajustes-total";
import { countMissingOrgDocs } from "@/lib/org/documents-status";
import { BOT_FAQ_KEY, countMissingBotFaq, parseBotFaq } from "@/lib/bot/faq-config";
import { ORG_SETTINGS_KEY, countMissingOrg, parseOrg } from "@/lib/org/settings";
import { countMissingPlanes, parsePlans, PLANS_SETTINGS_KEY } from "@/lib/paciente/plans";
import { INCORPORACION_PLAN_KEY, countMissingPlan, parsePlan } from "@/lib/incorporacion/plan";

type SettingsReader = {
  from(table: "business_settings"): {
    select(cols: string): { in(col: string, keys: string[]): PromiseLike<{ data: { key: string; value: unknown }[] | null; error: unknown }> };
  };
};

/**
 * Pendientes de Ajustes de la ONG: documentos, marca, datos legales, contacto, planes de membresía y las respuestas automáticas del bot
 * (consultas del bot e incorporación de socios). Única fuente del menú y del sub-menú.
 */
export async function getAjustesPending(db: unknown, tenantId: string, isAdmin: boolean): Promise<AjustesPending> {
  if (!isAdmin) return sumAjustesPending(0, 0);
  const docs = await countMissingOrgDocs(db, true);
  let brand = 0;
  try {
    const b = await getBrandingForTenant(tenantId);
    brand = countMissingBrandAssets({ mark: b.logoMarkUrl, wordmark: b.logoWordmarkUrl, favicon: b.faviconUrl, og: b.ogImageUrl });
  } catch {
    brand = 0;
  }
  // Sin lectura (error de red): se cuenta como 0 para no mostrar un número falso.
  let bot = 0;
  let incorporacion = 0;
  let legal = 0;
  let contacto = 0;
  let planes = 0;
  try {
    const { data, error } = await (db as SettingsReader).from("business_settings").select("key,value").in("key", [BOT_FAQ_KEY, INCORPORACION_PLAN_KEY, ORG_SETTINGS_KEY, PLANS_SETTINGS_KEY]);
    if (!error) {
      const byKey = new Map((data ?? []).map((r) => [r.key, r.value]));
      bot = countMissingBotFaq(parseBotFaq(byKey.get(BOT_FAQ_KEY)));
      incorporacion = countMissingPlan(parsePlan(byKey.get(INCORPORACION_PLAN_KEY)));
      const org = parseOrg(byKey.get(ORG_SETTINGS_KEY));
      legal = countMissingOrg(org, "legal");
      contacto = countMissingOrg(org, "contacto");
      planes = countMissingPlanes(parsePlans(byKey.get(PLANS_SETTINGS_KEY)));
    }
  } catch {
    bot = 0;
    incorporacion = 0;
    legal = 0;
    contacto = 0;
    planes = 0;
  }
  return sumAjustesPending(docs, brand, { bot, incorporacion, legal, contacto, planes });
}
