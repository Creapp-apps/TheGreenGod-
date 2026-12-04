import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";

/* eslint-disable @typescript-eslint/no-explicit-any */

const own = (v: string | undefined): string | null => (v && v.trim() ? v.trim() : null);

/**
 * ONG dueña de un payload de webhook de Meta. El webhook no tiene Host ni sesión: la ONG sale SOLO de los ids de
 * la cuenta del payload (ya verificado por firma), nunca de texto del usuario.
 * Hasta la Fase 5 (integraciones por ONG) todas las credenciales de Meta son de LEGACY_INTEGRATION_TENANT_ID:
 * se devuelve esa ONG solo si TODOS los `phone_number_id` (WhatsApp) o `entry.id` (Instagram) del payload coinciden
 * con los de las variables de entorno actuales; si no (o si falta alguna variable), `null` → se descarta.
 * Las variables se leen en cada llamada (no al cargar el módulo).
 */
export function resolveInboundTenant(payload: unknown): string | null {
  const p = payload as any;
  const entries: any[] = Array.isArray(p?.entry) ? p.entry : [];
  if (entries.length === 0) return null;

  if (p?.object === "whatsapp_business_account") {
    const expected = own(process.env.WHATSAPP_PHONE_NUMBER_ID);
    if (!expected) return null;
    let seen = 0;
    for (const entry of entries) {
      for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
        if (change?.field !== "messages") continue;
        const id = change?.value?.metadata?.phone_number_id;
        if (typeof id !== "string" || id !== expected) return null;
        seen++;
      }
    }
    return seen > 0 ? LEGACY_INTEGRATION_TENANT_ID : null;
  }

  if (p?.object === "instagram") {
    const expected = [own(process.env.IG_USER_ID), own(process.env.PAGE_ID)].filter((v): v is string => v !== null);
    if (expected.length === 0) return null;
    for (const entry of entries) {
      if (typeof entry?.id !== "string" || !expected.includes(entry.id)) return null;
    }
    return LEGACY_INTEGRATION_TENANT_ID;
  }

  return null;
}
