"use server";

import { z } from "zod";
import { requirePermission } from "@/lib/auth/roles";
import { disconnectIntegration, getIntegration, getIntegrationSecrets, invalidateIntegrationCache, rotateWebhookKey, saveIntegration } from "@/lib/integrations/service";
import { verifyMetaOwnership, type MetaIdField } from "@/lib/integrations/verify-meta";
import { rethrowTenantDenial } from "@/lib/tenant/request-db";
import {
  CHAT_NUMBER_INVALID,
  DISCONNECT_FAILED,
  DUPLICATE_IDENTIFIER,
  ID_NO_PERTENECE,
  INVALID_INPUT,
  META_NO_DISPONIBLE,
  PAGINA_REQUERIDA,
  WABA_REQUERIDA,
  ROTATE_FAILED,
  ROTATE_NEEDS_INTEGRATION,
  SAVE_FAILED,
  TOKEN_INVALIDO,
  TOKEN_REQUERIDO,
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

const VERIFIED_KEYS = { phoneNumberId: "phone_number_id", igUserId: "ig_user_id", pageId: "page_id", wabaId: "waba_id" } as const;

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
    // Ausente = se conserva; "" = se borra; con valor = se reemplaza. Solo se mandan los CAMBIOS: se mezclan al
    // escribir, así un guardado concurrente de otros ids no se pisa.
    const stored: Record<string, string> = { ...(current?.publicIdentifiers ?? {}) };
    const set: Record<string, string> = {};
    const del: string[] = [];
    for (const [field, key] of Object.entries(PUBLIC_KEYS) as [keyof typeof PUBLIC_KEYS, string][]) {
      const v = d[field];
      if (v === undefined) continue;
      if (v === "") {
        del.push(key);
        delete stored[key];
      } else set[key] = v;
    }
    const secrets: Record<string, string> = {};
    for (const f of ["appSecret", "verifyToken", "graphToken"] as const) if (d[f]) secrets[f] = d[f];

    // Propiedad de los ids: solo los que cambiaron se verifican contra Graph, con el token de ESTA ONG (el nuevo o el
    // guardado). Sin token no se pueden guardar ids. Todo esto va antes de escribir: si falla, no se toca nada.
    const changed: Partial<Record<MetaIdField, string>> = {};
    for (const [field, key] of Object.entries(VERIFIED_KEYS) as [keyof typeof VERIFIED_KEYS, MetaIdField][]) {
      const v = d[field];
      if (v && v !== stored[key]) changed[key] = v;
    }
    if (Object.keys(changed).length > 0) {
      let graphToken = d.graphToken || "";
      if (!graphToken) {
        try {
          graphToken = (await getIntegrationSecrets(tenantId, "meta"))?.secrets.graphToken ?? "";
        } catch {
          graphToken = ""; // credenciales ilegibles: sin token no se verifica
        }
      }
      if (!graphToken) return { ok: false, error: TOKEN_REQUERIDO };
      const v = await verifyMetaOwnership({ graphToken, identifiers: changed, stored });
      if (!v.ok) {
        if (v.reason === "invalid_token") return { ok: false, error: TOKEN_INVALIDO };
        if (v.reason === "unavailable") return { ok: false, error: META_NO_DISPONIBLE };
        if (v.reason === "missing_parent") return { ok: false, error: v.parent === "page_id" ? PAGINA_REQUERIDA : WABA_REQUERIDA };
        const field = (Object.entries(VERIFIED_KEYS).find(([, k]) => k === v.field)?.[0] ?? "phoneNumberId") as IdentifierField;
        return { ok: false, error: ID_NO_PERTENECE(field) };
      }
    }

    await saveIntegration(tenantId, "meta", { identifierPatch: { set, delete: del }, secrets });
    invalidateIntegrationCache(tenantId);
    return { ok: true };
  } catch (e) {
    rethrowTenantDenial(e);
    if (isDuplicate(e)) return { ok: false, error: DUPLICATE_IDENTIFIER };
    if (e instanceof Error && e.message === "integrations_conflict") return { ok: false, error: SAVE_FAILED };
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
