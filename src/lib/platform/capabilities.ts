import "server-only";
import { notFound } from "next/navigation";
import { requirePlatformAdmin, type PlatformRole } from "@/lib/platform/auth";

/**
 * Capacidades del panel de plataforma por rol (Fase 6). `owner` todas; `support` lee ONG, soporte, auditoría y
 * alertas e invita; `readonly` solo lee ONG, auditoría y alertas. Un rol que no está en la tabla no puede nada.
 */
export const CAPABILITIES = [
  "tenants:read",
  "tenants:write",
  "plans:write",
  "support:read",
  "support:invite",
  "audit:read",
  "alerts:read",
  "alerts:resolve",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

const BY_ROLE: Record<PlatformRole, ReadonlySet<Capability>> = {
  owner: new Set(CAPABILITIES),
  support: new Set<Capability>(["tenants:read", "support:read", "support:invite", "audit:read", "alerts:read"]),
  readonly: new Set<Capability>(["tenants:read", "audit:read", "alerts:read"]),
};

export function can(role: PlatformRole, cap: Capability): boolean {
  return BY_ROLE[role]?.has(cap) ?? false;
}

/**
 * Exige superadmin con MFA (requirePlatformAdmin) y además la capacidad. Sin ella responde 404 (notFound): no
 * redirige (podría hacer un loop) ni dice qué falta.
 */
export async function requirePlatformCapability(cap: Capability): Promise<{ id: string; role: PlatformRole }> {
  const admin = await requirePlatformAdmin();
  if (!can(admin.role, cap)) notFound();
  return admin;
}
