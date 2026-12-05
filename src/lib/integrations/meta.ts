import "server-only";
import type { SecretPayload } from "@/lib/crypto/integration-secrets";
import { getIntegrationSecrets, type IntegrationRow } from "./service";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type MetaCreds = {
  appSecret: string;
  verifyToken: string;
  graphToken: string;
  phoneNumberId?: string;
  igUserId?: string;
  pageId?: string;
  wabaId?: string;
};

/** Arma las credenciales desde una integración leída; null si no está conectada o le faltan los tres secretos. */
export function credsFromIntegration(got: { row: IntegrationRow; secrets: SecretPayload } | null): MetaCreds | null {
  if (!got || got.row.status !== "connected") return null;
  const { appSecret, verifyToken, graphToken } = got.secrets;
  if (!appSecret || !verifyToken || !graphToken) return null;
  const ids = got.row.publicIdentifiers;
  return {
    appSecret,
    verifyToken,
    graphToken,
    phoneNumberId: ids.phone_number_id || undefined,
    igUserId: ids.ig_user_id || undefined,
    pageId: ids.page_id || undefined,
    wabaId: ids.waba_id || undefined,
  };
}

/** Credenciales de Meta de la ONG, o null si no hay integración conectada con los tres secretos. */
export async function getMetaCreds(tenantId: string): Promise<MetaCreds | null> {
  return credsFromIntegration(await getIntegrationSecrets(tenantId, "meta"));
}

const own = (v: string | undefined): string | null => (v && v.trim() ? v.trim() : null);

/**
 * ¿El payload (ya verificado por firma) es de esta cuenta? WhatsApp: TODOS los metadata.phone_number_id igual al
 * configurado. Instagram/Page: TODOS los entry[].id en {ig_user_id, page_id}. Cualquier otra cosa, o sin
 * identificadores configurados, es false: un payload mezclado con una cuenta ajena se descarta entero.
 */
export function matchesIdentifiers(payload: unknown, ids: Record<string, string>): boolean {
  const p = payload as any;
  const entries: any[] = Array.isArray(p?.entry) ? p.entry : [];
  if (entries.length === 0) return false;

  if (p?.object === "whatsapp_business_account") {
    const expected = own(ids.phone_number_id);
    if (!expected) return false;
    let seen = 0;
    for (const entry of entries) {
      for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
        if (change?.field !== "messages") continue;
        const id = change?.value?.metadata?.phone_number_id;
        if (typeof id !== "string" || id !== expected) return false;
        seen++;
      }
    }
    return seen > 0;
  }

  if (p?.object === "instagram" || p?.object === "page") {
    const expected = [own(ids.ig_user_id), own(ids.page_id)].filter((v): v is string => v !== null);
    if (expected.length === 0) return false;
    return entries.every((entry) => typeof entry?.id === "string" && expected.includes(entry.id));
  }

  return false;
}
