import "server-only";
import { notFound } from "next/navigation";
import { requirePlatformAdmin, type PlatformRole } from "@/lib/platform/auth";
import { can, type Capability } from "./capability-table";

export { CAPABILITIES, can, type Capability } from "./capability-table";

/**
 * Exige superadmin con MFA (requirePlatformAdmin) y además la capacidad. Sin ella responde 404 (notFound): no
 * redirige (podría hacer un loop) ni dice qué falta.
 */
export async function requirePlatformCapability(cap: Capability): Promise<{ id: string; role: PlatformRole }> {
  const admin = await requirePlatformAdmin();
  if (!can(admin.role, cap)) notFound();
  return admin;
}
