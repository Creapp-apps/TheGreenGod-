"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { addCustomDomain, checkDomain, defaultDomainDeps, removeDomain, setPrimaryDomain, type DomainDeps } from "@/lib/domains/service";
import type { DnsRecord } from "@/lib/domains/provider";

// El tenantId sale SOLO de requirePermission (sesión verificada): ningún campo del form ni argumento lo reemplaza.
// Cada action pide el permiso ANTES de leer nada del request.

export type DomainActionResult = { ok: boolean; error?: string };
export type AddDomainResult = DomainActionResult & { domainId?: string; records?: DnsRecord[] };
export type CheckDomainResult = DomainActionResult & { status?: "pending" | "verified" | "misconfigured" | "error" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = "/admin/ajustes/dominios";

/** Deps del servicio; si falta configuración en producción, la acción falla cerrado con un código fijo. */
function deps(): DomainDeps | null {
  try {
    return defaultDomainDeps();
  } catch {
    console.error("[dominios] falta configuración del proveedor de dominios");
    return null;
  }
}

export async function addDomainAction(formData: FormData): Promise<AddDomainResult> {
  const { tenantId } = await requirePermission("dominios");
  const raw = formData.get("hostname");
  if (typeof raw !== "string") return { ok: false, error: "invalido" };
  const d = deps();
  if (!d) return { ok: false, error: "configuracion" };
  const res = await addCustomDomain(tenantId, raw, d);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(PATH);
  return { ok: true, domainId: res.domainId, records: res.records };
}

export async function checkDomainAction(domainId: string): Promise<CheckDomainResult> {
  const { tenantId } = await requirePermission("dominios");
  if (typeof domainId !== "string" || !UUID.test(domainId)) return { ok: false, error: "no_encontrado" };
  const d = deps();
  if (!d) return { ok: false, error: "configuracion" };
  const res = await checkDomain(tenantId, domainId, d);
  if ("error" in res) return { ok: false, error: res.error };
  revalidatePath(PATH);
  return { ok: true, status: res.status };
}

export async function setPrimaryDomainAction(domainId: string): Promise<DomainActionResult> {
  const { tenantId } = await requirePermission("dominios");
  if (typeof domainId !== "string" || !UUID.test(domainId)) return { ok: false, error: "no_encontrado" };
  const d = deps();
  if (!d) return { ok: false, error: "configuracion" };
  const res = await setPrimaryDomain(tenantId, domainId, d);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(PATH);
  return { ok: true };
}

export async function removeDomainAction(domainId: string): Promise<DomainActionResult> {
  const { tenantId } = await requirePermission("dominios");
  if (typeof domainId !== "string" || !UUID.test(domainId)) return { ok: false, error: "no_encontrado" };
  const d = deps();
  if (!d) return { ok: false, error: "configuracion" };
  const res = await removeDomain(tenantId, domainId, d);
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath(PATH);
  return { ok: true };
}
