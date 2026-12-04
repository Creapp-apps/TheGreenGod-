"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { createServerClient } from "@/lib/supabase/server";
import { SITE_COPY_KEY, parseOverrides, type CopyOverrides } from "@/lib/site-copy/copy";
import { FAQ_LIMITS, FIELD_BY_KEY, type FaqItem } from "@/lib/site-copy/schema";

type Result = { ok: boolean; error?: string; fieldErrors?: Record<string, string> };

/** Lo guardado hoy (solo cambios respecto de los textos originales). Solo admin. */
export async function getCopyOverrides(): Promise<CopyOverrides> {
  await requirePermission("ajustes");
  const { data, error } = await (await createServerClient()).from("business_settings").select("value").eq("key", SITE_COPY_KEY).maybeSingle();
  if (error) console.error("[textos] getCopyOverrides falló", error);
  return parseOverrides((data as { value?: unknown } | null)?.value);
}

/**
 * Guarda todos los cambios de una vez. `fields` trae el valor actual de cada campo editado;
 * lo vacío o igual al original se descarta (vuelve al texto original). business_settings solo se
 * escribe con getTenantDb (ONG de la sesión), después de validar el rol.
 */
export async function saveSiteCopy(input: { fields: Record<string, string>; faq: FaqItem[] | null }): Promise<Result> {
  const { tenantId } = await requirePermission("ajustes");

  const fieldErrors: Record<string, string> = {};
  for (const [key, raw] of Object.entries(input.fields ?? {})) {
    const def = FIELD_BY_KEY[key];
    if (!def || typeof raw !== "string") continue;
    const v = raw.trim();
    if (v.length > def.max) fieldErrors[key] = `Máximo ${def.max} caracteres.`;
    else if ((v.match(/\*/g) ?? []).length % 2 === 1) fieldErrors[key] = "Falta cerrar un asterisco (*).";
  }
  const faq = input.faq;
  if (faq) {
    if (faq.length > FAQ_LIMITS.maxItems) return { ok: false, error: `Podés cargar hasta ${FAQ_LIMITS.maxItems} preguntas.` };
    faq.forEach((it, i) => {
      if (!it.q?.trim() || !it.a?.trim()) fieldErrors[`faq.${i}`] = "Completá la pregunta y la respuesta (o quitala).";
      else if (it.q.trim().length > FAQ_LIMITS.q || it.a.trim().length > FAQ_LIMITS.a) fieldErrors[`faq.${i}`] = "Pregunta o respuesta demasiado larga.";
    });
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, error: "datos_invalidos", fieldErrors };

  const value = parseOverrides({ fields: input.fields, faq });
  const { error } = await getTenantDb(tenantId)
    .from("business_settings")
    .upsert({ tenant_id: tenantId, key: SITE_COPY_KEY, value, updated_at: new Date().toISOString() }, { onConflict: "tenant_id,key" });
  if (error) {
    console.error("[textos] saveSiteCopy falló", error);
    return { ok: false, error: "error_guardar" };
  }
  revalidatePath("/admin/ajustes/textos");
  // Todo el sitio público lee estos textos.
  revalidatePath("/", "layout");
  return { ok: true };
}
