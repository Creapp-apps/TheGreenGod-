import "server-only";
import { createPlatformClient } from "@/lib/platform/db";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";

/** Ids de las ONG activas (sin la de plataforma): lo que recorren los crons de seguimiento. */
export async function listActiveTenantIds(limit = 200): Promise<string[]> {
  const { data, error } = await createPlatformClient().from("tenants").select("id").eq("status", "active").neq("id", PLATFORM_TENANT_ID).limit(limit);
  if (error) throw new Error("tenants_list_failed");
  return (data ?? []).map((t) => t.id).filter((id) => id !== PLATFORM_TENANT_ID);
}
