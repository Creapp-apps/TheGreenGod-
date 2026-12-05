import "server-only";
import { parseOrg, ORG_SETTINGS_KEY } from "@/lib/org/settings";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForTenant } from "./branding";
import { MIONG_BRAND } from "./defaults";
import { metaName } from "./metadata";
import type { OngTextVars } from "./ong-fill";

export { fillOng, fillOngRecord, type OngTextVars } from "./ong-fill";

/** Datos de la ONG del pedido a partir del nombre ya resuelto y el valor guardado en `organization`. Pura. */
export function ongVarsFrom(name: string, orgValue: unknown): OngTextVars {
  const o = parseOrg(orgValue);
  const address = [o.legal_address, o.city, o.province].filter(Boolean).join(", ") || null;
  return { name, legalName: o.legal_name, email: o.contact_email, phone: o.contact_phone, address };
}

/**
 * Datos de la ONG para textos fuera de un pedido (bot, webhooks). `tenantId` sale de la conversación o de la sesión
 * verificada. Si algo falla devuelve el nombre neutro de la plataforma (nunca el de otra ONG) y datos vacíos.
 */
export async function getOngTextVars(tenantId: string): Promise<OngTextVars> {
  try {
    const brand = await getBrandingForTenant(tenantId);
    let org: unknown = null;
    try {
      const { data } = await getTenantDb(tenantId).from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle();
      org = (data as { value?: unknown } | null)?.value ?? null;
    } catch {
      console.error("[marca] no se pudieron leer los datos de la ONG");
    }
    return ongVarsFrom(metaName(brand), org);
  } catch {
    console.error("[marca] getOngTextVars falló");
    return ongVarsFrom(MIONG_BRAND.name, null);
  }
}
