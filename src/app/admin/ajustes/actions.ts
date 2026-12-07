"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { createServerClient } from "@/lib/supabase/server";
import {
  formatCuit,
  ORG_SETTINGS_KEY,
  orgSchemaFor,
  parseOrg,
  type OrgSection,
  type OrgSettings,
  type OrgSettingsInput,
} from "@/lib/org/settings";

export async function getOrgSettings(): Promise<OrgSettings> {
  await requirePermission("ajustes");
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("business_settings")
    .select("value")
    .eq("key", ORG_SETTINGS_KEY)
    .maybeSingle();
  if (error) console.error("[ajustes] getOrgSettings falló", error);
  return parseOrg(data?.value);
}

export async function saveOrgSettings(
  input: OrgSettingsInput,
  section: OrgSection,
): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }> {
  const { tenantId } = await requirePermission("ajustes");

  const parsed = orgSchemaFor(section).safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0] ?? "");
      if (k && !fieldErrors[k]) fieldErrors[k] = issue.message;
    }
    return { ok: false, error: "datos_invalidos", fieldErrors };
  }

  const value: OrgSettings = { ...parsed.data, cuit: parsed.data.cuit ? formatCuit(parsed.data.cuit) : null };

  // business_settings no tiene policies de escritura para usuarios: se escribe con getTenantDb, con la ONG de la
  // sesión verificada (nunca del cuerpo), después de validar el rol.
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: ORG_SETTINGS_KEY, value, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[ajustes] saveOrgSettings falló", error);
    return { ok: false, error: "error_guardar" };
  }
  revalidatePath("/admin/ajustes");
  // El pie de página público muestra estos datos: se regenera todo el sitio.
  revalidatePath("/", "layout");
  return { ok: true };
}
