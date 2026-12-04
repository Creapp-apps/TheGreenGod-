import "server-only";
import { cache } from "react";
import { requestTenantDb, rethrowTenantDenial } from "@/lib/tenant/request-db";
import { DEFAULT_SITE_COPY, SITE_COPY_KEY, mergeCopy, parseOverrides, type SiteCopy } from "./copy";

// Textos del sitio público. Una consulta por request (cache de React). Ante cualquier falla de la
// base devuelve los textos originales: el sitio nunca se rompe por un problema de ajustes.
export const getSiteCopy = cache(async (): Promise<SiteCopy> => {
  const db = await requestTenantDb();
  try {
    const { data } = await db.from("business_settings").select("value").eq("key", SITE_COPY_KEY).maybeSingle();
    return mergeCopy(parseOverrides((data as { value?: unknown } | null)?.value));
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[textos] getSiteCopy falló", e);
    return DEFAULT_SITE_COPY;
  }
});
