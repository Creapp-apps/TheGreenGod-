"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/roles";
import { disconnectIntegration, getIntegration, invalidateIntegrationCache, rotateWebhookKey, saveIntegration } from "@/lib/integrations/service";
import { rethrowTenantDenial } from "@/lib/tenant/request-db";
import {
  CHAT_NUMBER_INVALID,
  DISCONNECT_FAILED,
  DUPLICATE_IDENTIFIER,
  INVALID_INPUT,
  ROTATE_FAILED,
  ROTATE_NEEDS_INTEGRATION,
  SAVE_FAILED,
  identifierInvalid,
  secretInvalid,
  type IdentifierField,
  type SecretField,
} from "./messages";

// Reglas de esta pantalla (solo Presidente: permiso `integraciones`):
// - Cada action pide el permiso ANTES de leer nada del input. El tenantId sale SOLO de requirePermission (sesión
//   verificada): cualquier tenantId que venga en el input se descarta (zod no lo conserva).
// - Los secretos solo entran: ninguna action devuelve ni un secreto ni sus últimos 4 (los hints los arma la página
//   en el servidor). Un secreto vacío o ausente conserva el guardado.
// - Sin revalidatePath: la página es dinámica (depende del Host) y el cliente hace router.refresh().

export type IntegrationActionResult = { ok: true } | { ok: false; error: string };

export type SaveMetaInput = {
  appSecret?: string;
  verifyToken?: string;
  graphToken?: string;
  phoneNumberId?: string;
  igUserId?: string;
  pageId?: string;
  wabaId?: string;
  chatNumber?: string;
};

const secret = (f: SecretField) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || (v.length >= 8 && v.length <= 512 && !/\s/.test(v)), secretInvalid(f))
    .optional();
const identifier = (f: IdentifierField) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{5,25}$/.test(v), identifierInvalid(f))
    .optional();
const chatNumber = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()+-]/g, ""))
  .refine((v) => v === "" || /^\d{8,15}$/.test(v), CHAT_NUMBER_INVALID)
  .optional();

const inputSchema = z.object({
  appSecret: secret("appSecret"),
  verifyToken: secret("verifyToken"),
  graphToken: secret("graphToken"),
  phoneNumberId: identifier("phoneNumberId"),
  igUserId: identifier("igUserId"),
  pageId: identifier("pageId"),
  wabaId: identifier("wabaId"),
  chatNumber,
});

const PUBLIC_KEYS = {
  phoneNumberId: "phone_number_id",
  igUserId: "ig_user_id",
  pageId: "page_id",
  wabaId: "waba_id",
  chatNumber: "chat_number",
} as const;

function isDuplicate(e: unknown): boolean {
  const m = e instanceof Error ? e.message : "";
  return /duplicate key|23505|unique constraint/i.test(m);
}

export async function saveMetaIntegration(input: SaveMetaInput): Promise<IntegrationActionResult> {
  const { tenantId } = await requirePermission("integraciones");
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    // Solo los mensajes propios (es-AR); los de zod por tipo (null, número...) salen en inglés.
    const own = parsed.error.issues.find((i) => i.code === "custom");
    return { ok: false, error: own?.message ?? INVALID_INPUT };
  }
  const d = parsed.data;

  try {
    const current = await getIntegration(tenantId, "meta");
    // Ausente = se conserva; "" = se borra; con valor = se reemplaza.
    const publicIdentifiers: Record<string, string> = { ...(current?.publicIdentifiers ?? {}) };
    for (const [field, key] of Object.entries(PUBLIC_KEYS) as [keyof typeof PUBLIC_KEYS, string][]) {
      const v = d[field];
      if (v === undefined) continue;
      if (v === "") delete publicIdentifiers[key];
      else publicIdentifiers[key] = v;
    }
    const secrets: Record<string, string> = {};
    for (const f of ["appSecret", "verifyToken", "graphToken"] as const) if (d[f]) secrets[f] = d[f];

    await saveIntegration(tenantId, "meta", { publicIdentifiers, secrets });
    invalidateIntegrationCache(tenantId);
    return { ok: true };
  } catch (e) {
    rethrowTenantDenial(e);
    if (isDuplicate(e)) return { ok: false, error: DUPLICATE_IDENTIFIER };
    console.error("[integraciones] no se pudo guardar", { name: (e as Error)?.name });
    return { ok: false, error: SAVE_FAILED };
  }
}

export async function disconnectMeta(): Promise<IntegrationActionResult> {
  const { tenantId } = await requirePermission("integraciones");
  try {
    await disconnectIntegration(tenantId, "meta");
    invalidateIntegrationCache(tenantId);
    return { ok: true };
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[integraciones] no se pudo desconectar", { name: (e as Error)?.name });
    return { ok: false, error: DISCONNECT_FAILED };
  }
}

/** Genera otra clave para la URL del webhook (la anterior deja de valer). La clave nueva la muestra la página. */
export async function rotateMetaWebhookKey(): Promise<IntegrationActionResult> {
  const { tenantId } = await requirePermission("integraciones");
  try {
    if (!(await getIntegration(tenantId, "meta"))) return { ok: false, error: ROTATE_NEEDS_INTEGRATION };
    await rotateWebhookKey(tenantId, "meta");
    invalidateIntegrationCache(tenantId);
    return { ok: true };
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[integraciones] no se pudo rotar la clave", { name: (e as Error)?.name });
    return { ok: false, error: ROTATE_FAILED };
  }
}
