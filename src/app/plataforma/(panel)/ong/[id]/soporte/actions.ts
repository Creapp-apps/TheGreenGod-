"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { actionError, INVALID_TENANT, parseTenantId, text } from "@/lib/platform/panel-input";
import { requestSupportGrant, revokeSupportGrant } from "@/lib/platform/support";

export type SupportPanelResult = { ok: true; message?: string } | { ok: false; error: string };

/** Pide un acceso de soporte (hasta 60 minutos, con motivo). Si sale bien, lleva al diagnóstico de ese acceso. */
export async function requestSupportGrantAction(_prev: SupportPanelResult | undefined, formData: FormData): Promise<SupportPanelResult> {
  const admin = await requirePlatformCapability("support:invite");
  const id = parseTenantId(formData.get("tenantId"));
  if (!id) return { ok: false, error: INVALID_TENANT };
  let grantId: string;
  try {
    ({ grantId } = await requestSupportGrant(admin, id, text(formData, "reason"), Number(text(formData, "minutes"))));
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  revalidatePath(`/plataforma/ong/${id}/soporte`);
  redirect(`/plataforma/ong/${id}/soporte?acceso=${grantId}`);
}

export async function revokeSupportGrantPanelAction(_prev: SupportPanelResult | undefined, formData: FormData): Promise<SupportPanelResult> {
  const admin = await requirePlatformCapability("support:invite");
  const id = parseTenantId(formData.get("tenantId"));
  const grantId = parseTenantId(formData.get("grantId"));
  if (!id || !grantId) return { ok: false, error: INVALID_TENANT };
  try {
    await revokeSupportGrant({ kind: "platform", actor: admin }, id, grantId);
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  revalidatePath(`/plataforma/ong/${id}/soporte`);
  return { ok: true, message: "Acceso revocado." };
}
