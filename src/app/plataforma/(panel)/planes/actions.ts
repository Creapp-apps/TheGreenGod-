"use server";

import { revalidatePath } from "next/cache";
import { upsertPlan } from "@/lib/platform/admin";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { actionError, capOf, parseTenantId, text } from "@/lib/platform/panel-input";

export type PlanActionResult = { ok: true; message: string } | { ok: false; error: string };

/** Alta (sin id) o edición (con id) de un plan. Editar un plan no cambia los topes ya copiados a las ONG. */
export async function savePlanAction(_prev: PlanActionResult | undefined, formData: FormData): Promise<PlanActionResult> {
  const admin = await requirePlatformCapability("plans:write");
  const rawId = text(formData, "id");
  const id = rawId ? parseTenantId(rawId) : undefined;
  if (rawId && !id) return { ok: false, error: "El plan indicado no es válido." };
  const name = text(formData, "name");
  if (!name) return { ok: false, error: "El nombre del plan es obligatorio." };
  const messagesMonth = capOf(text(formData, "messagesMonth"));
  const nluMonth = capOf(text(formData, "nluMonth"));
  const staffMax = capOf(text(formData, "staffMax"));
  const membersMax = capOf(text(formData, "membersMax"));
  const storageMb = capOf(text(formData, "storageMb"));
  if ([messagesMonth, nluMonth, staffMax, membersMax, storageMb].some(Number.isNaN)) return { ok: false, error: "Los topes tienen que ser números enteros o quedar vacíos (sin tope)." };
  try {
    await upsertPlan(admin, { id: id ?? undefined, name, messagesMonth, nluMonth, staffMax, membersMax, storageMb, hardBlock: formData.get("hardBlock") === "on", active: formData.get("active") === "on" });
  } catch (e) {
    return { ok: false, error: actionError(e) };
  }
  revalidatePath("/plataforma/planes");
  return { ok: true, message: id ? "Plan actualizado." : "Plan creado." };
}
