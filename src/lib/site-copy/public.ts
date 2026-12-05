import "server-only";
import { cache } from "react";
import { getBranding } from "@/lib/brand/branding";
import { MIONG_BRAND } from "@/lib/brand/defaults";
import { metaName } from "@/lib/brand/metadata";
import { ongVarsFrom } from "@/lib/brand/ong-text";
import { ORG_SETTINGS_KEY } from "@/lib/org/settings";
import { requestTenantDb, rethrowTenantDenial } from "@/lib/tenant/request-db";
import { DEFAULT_SITE_COPY, SITE_COPY_KEY, fillSiteCopy, mergeCopy, parseOverrides, type SiteCopy } from "./copy";

// Textos del sitio público. Una consulta por request (cache de React). Ante cualquier falla de la
// base devuelve los textos originales: el sitio nunca se rompe por un problema de ajustes.
// Los {{ong.*}} se completan acá, DESPUÉS de fusionar los cambios de la ONG, con los datos de la ONG del pedido.
export const getSiteCopy = cache(async (): Promise<SiteCopy> => {
  const db = await requestTenantDb();
  let name: string = MIONG_BRAND.name;
  try {
    name = metaName(await getBranding());
  } catch (e) {
    rethrowTenantDenial(e);
  }
  try {
    const { data } = await db.from("business_settings").select("key, value").in("key", [SITE_COPY_KEY, ORG_SETTINGS_KEY]);
    const rows = (data ?? []) as { key: string; value?: unknown }[];
    const valueOf = (k: string) => rows.find((r) => r.key === k)?.value;
    return fillSiteCopy(mergeCopy(parseOverrides(valueOf(SITE_COPY_KEY))), ongVarsFrom(name, valueOf(ORG_SETTINGS_KEY)));
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[textos] getSiteCopy falló", e);
    return fillSiteCopy(DEFAULT_SITE_COPY, ongVarsFrom(name, null));
  }
});
