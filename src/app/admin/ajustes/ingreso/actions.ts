"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/roles";
import { ACCESS_CAPACITY_MAX, PORTAL_MODES, type PortalMode } from "@/lib/portal/gate";
import { releaseEntry, saveConfig } from "@/lib/portal/store";

// Solo quien administra (permiso `ajustes`). Cada action pide el permiso ANTES de leer nada del request; la ONG sale
// de la sesión verificada, nunca del formulario. Sin revalidatePath: la página es dinámica y depende del Host.

export type SaveAccessResult = { ok: true } | { ok: false; error: "invalido" | "ocupados" | "guardar"; maxSeq?: number };

const schema = z.object({
  mode: z.enum(PORTAL_MODES as [PortalMode, ...PortalMode[]]),
  capacity: z.number().int().min(1).max(ACCESS_CAPACITY_MAX),
});

export async function saveAccessSettings(input: { mode: PortalMode; capacity: number }): Promise<SaveAccessResult> {
  const { tenantId } = await requirePermission("ajustes");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalido" };
  try {
    const r = await saveConfig(tenantId, parsed.data);
    return r.ok ? { ok: true } : { ok: false, error: "ocupados", maxSeq: r.maxSeq };
  } catch {
    console.error("[ingreso] no se pudo guardar la configuración");
    return { ok: false, error: "guardar" };
  }
}

export async function releaseAccessEntry(entryId: string): Promise<{ ok: boolean }> {
  const { tenantId } = await requirePermission("ajustes");
  if (!z.string().uuid().safeParse(entryId).success) return { ok: false };
  try {
    await releaseEntry(tenantId, entryId);
    return { ok: true };
  } catch {
    console.error("[ingreso] no se pudo liberar un ingreso");
    return { ok: false };
  }
}
