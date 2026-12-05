import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import { defaultDomainDeps } from "@/lib/domains/service";
import type { DomainProvider } from "@/lib/domains/provider";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { raiseAlert } from "./alerts";
import { recordAudit } from "./audit";
import { invalidateTenantCaches } from "./invalidate";
import { EXPORTS_BUCKET, removePrefix, TENANT_BUCKETS } from "./storage-admin";

// Purga verificable de una ONG cancelada cuyo plazo de retención venció. Orden (cada paso es idempotente: si algo falla a
// mitad, repetir la purga lo completa):
//   1 verificar `cancelled` + `purge_after` vencido + sin purgar (purge_tenant_rows lo vuelve a exigir en SQL)
//   2 quitar del proveedor los dominios propios (tolera "no existe")
//   3 borrar las credenciales cifradas (tenant_integrations) antes que nada de lo irreversible
//   4 borrar los archivos de los 5 buckets y las exportaciones (`<tenantId>/`)
//   5 purge_tenant_rows: borra todas las filas de la ONG, sus usuarios de Auth (se anotan desde tenant_users y profiles
//     antes de borrarlos; en la misma transacción, porque borrarlos de a uno por GoTrue chocaría con la guarda del último
//     Presidente) y marca purged_at. Si queda alguna fila escrita en el medio, aborta SIN marcar purged_at.
//   6 auditar con conteos (sin datos personales). La fila de `tenants` queda: el slug sigue reservado.

export type PurgeResult = { tables: Record<string, number>; files: number; authUsers: number; domains: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 1000;
/** Tope de ONG por corrida del cron. */
export const PURGE_MAX_PER_RUN = 3;

export type PurgeDeps = { provider?: DomainProvider };

/** Las ONG que ya se pueden purgar (canceladas, vencidas, sin purgar), las más antiguas primero. */
export async function listPurgeableTenantIds(limit: number = PURGE_MAX_PER_RUN): Promise<string[]> {
  const { data, error } = await createPlatformClient()
    .from("tenants")
    .select("id")
    .eq("status", "cancelled")
    .is("purged_at", null)
    .not("purge_after", "is", null)
    .lte("purge_after", new Date().toISOString())
    .neq("id", PLATFORM_TENANT_ID)
    .order("purge_after")
    .limit(limit);
  if (error) throw new Error("purge_list_failed");
  return (data ?? []).map((t) => t.id).filter((id) => id !== PLATFORM_TENANT_ID);
}

async function removeCustomDomains(tenantId: string, deps: PurgeDeps): Promise<number> {
  const db = createPlatformClient();
  const hosts: string[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("tenant_domains")
      .select("hostname")
      .eq("tenant_id", tenantId)
      .eq("kind", "custom")
      .order("hostname")
      .range(from, from + PAGE - 1);
    if (error) throw new Error("purge_domains_failed");
    hosts.push(...(data ?? []).map((d) => d.hostname));
    if ((data ?? []).length < PAGE) break;
  }
  if (hosts.length === 0) return 0;
  const provider = deps.provider ?? defaultDomainDeps().provider;
  for (const h of hosts) await provider.remove(h); // si falla, lanza: las filas siguen y el reintento vuelve a pasar por acá
  return hosts.length;
}

export async function purgeTenant(tenantId: string, deps: PurgeDeps = {}): Promise<PurgeResult> {
  if (typeof tenantId !== "string" || !UUID.test(tenantId)) throw new Error("tenant_not_found");
  tenantId = tenantId.toLowerCase(); // storage-admin exige minúsculas: mismo criterio en todos los pasos
  if (tenantId === PLATFORM_TENANT_ID) throw new Error("platform_tenant");
  const db = createPlatformClient();

  // 1 verificar (sin tocar nada)
  const { data: t, error: te } = await db.from("tenants").select("status, purge_after, purged_at").eq("id", tenantId).maybeSingle();
  if (te) throw new Error("purge_read_failed");
  if (!t) throw new Error("tenant_not_found");
  if (t.status !== "cancelled" || t.purged_at !== null || !t.purge_after || new Date(t.purge_after).getTime() > Date.now()) {
    throw new Error("not_purgeable");
  }

  // 2 dominios
  const domains = await removeCustomDomains(tenantId, deps);

  // 3 credenciales
  const del = await db.from("tenant_integrations").delete().eq("tenant_id", tenantId);
  if (del.error) throw new Error("purge_secrets_failed");

  // 4 archivos
  let files = 0;
  for (const bucket of [...TENANT_BUCKETS, EXPORTS_BUCKET] as const) files += await removePrefix(bucket, tenantId);

  // 5 filas + usuarios de Auth + purged_at
  const { data, error } = await db.rpc("purge_tenant_rows", { p_tenant: tenantId });
  if (error) {
    throw new Error(error.message.includes("purge_incomplete") ? "purge_incomplete" : error.message.includes("purge_admin_user") ? "purge_admin_user" : "purge_rows_failed");
  }
  const { auth_users, ...tables } = (data ?? {}) as Record<string, number>;
  const result: PurgeResult = { tables, files, authUsers: auth_users ?? 0, domains };

  invalidateTenantCaches(tenantId);

  // 6 auditar: la purga ya está hecha, una falla de la auditoría no la deshace; queda una alerta persistente
  const rows = Object.values(tables).reduce((s, n) => s + n, 0);
  try {
    await recordAudit({
      actor: "system",
      tenantId,
      action: "tenant.purge",
      meta: { tables: Object.keys(tables).length, rows, files, auth_users: result.authUsers, domains },
    });
  } catch {
    await raiseAlert({ kind: "purge.audit_failed", severity: "critical", tenantId, dedupeKey: `purge-audit:${tenantId}` }).catch(() => {});
  }
  return result;
}
