"use server";

import { revalidatePath } from "next/cache";
import { resolveAlert } from "@/lib/platform/alerts";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { actionError, GENERIC_ERROR, text } from "@/lib/platform/panel-input";

export type AlertActionResult = { ok: true } | { ok: false; error: string };

export async function resolveAlertAction(_prev: AlertActionResult | undefined, formData: FormData): Promise<AlertActionResult> {
  const admin = await requirePlatformCapability("alerts:resolve");
  const raw = text(formData, "alertId");
  if (!/^\d{1,15}$/.test(raw) || Number(raw) < 1) return { ok: false, error: GENERIC_ERROR };
  try {
    await resolveAlert(Number(raw), admin);
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  revalidatePath("/plataforma/alertas");
  return { ok: true };
}
