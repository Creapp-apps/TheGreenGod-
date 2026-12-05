"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { actionError, parseTenantId, text } from "@/lib/platform/panel-input";
import { provisionTenant, type ProvisionResult } from "@/lib/platform/provision";

export type ProvisionActionResult = { ok: true; result: ProvisionResult } | { ok: false; error: string };

/** Alta de una ONG (idempotente: repetir con el mismo slug y el mismo Presidente reanuda). El enlace de invitación sale una sola vez. */
export async function provisionTenantAction(_prev: ProvisionActionResult | undefined, formData: FormData): Promise<ProvisionActionResult> {
  const admin = await requirePlatformCapability("tenants:write");
  const rawPlan = text(formData, "planId");
  const planId = rawPlan ? parseTenantId(rawPlan) : undefined;
  if (rawPlan && !planId) return { ok: false, error: "El plan indicado no es válido." };
  try {
    const result = await provisionTenant(admin, {
      slug: text(formData, "slug").toLowerCase(),
      name: text(formData, "name"),
      legalName: text(formData, "legalName") || undefined,
      cuit: text(formData, "cuit") || undefined,
      presidentEmail: text(formData, "presidentEmail"),
      presidentName: text(formData, "presidentName"),
      planId: planId ?? undefined,
    });
    revalidatePath("/plataforma", "layout");
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
}
