import type { PlatformRole } from "./auth"; // solo el tipo: este módulo es puro (sin next ni Auth)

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

