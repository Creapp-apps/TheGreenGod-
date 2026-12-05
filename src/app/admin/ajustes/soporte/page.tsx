import { requirePermission } from "@/lib/auth/roles";
import { loginEmailOf } from "@/lib/identity/users";
import { isSupportEnabled, listSupportGrants } from "@/lib/platform/support";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { SoporteForm, type GrantView } from "@/components/admin/ajustes/soporte-form";

export const dynamic = "force-dynamic";

export default async function SoportePage() {
  // El permiso primero; la ONG sale de la sesión verificada.
  const { tenantId } = await requirePermission("soporte");
  const [enabled, grants] = await Promise.all([isSupportEnabled(tenantId), listSupportGrants(tenantId)]);
  const views: GrantView[] = await Promise.all(
    grants.map(async (g) => ({
      id: g.id,
      admin: (await loginEmailOf(PLATFORM_TENANT_ID, g.adminId).catch(() => null)) ?? "Equipo de MiONG",
      reason: g.reason,
      grantedAt: g.grantedAt,
      expiresAt: g.expiresAt,
      state: g.revokedAt ? "revoked" : g.active ? "active" : "expired",
    })),
  );
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Soporte de MiONG</h2>
        <p className="text-sm text-neutral-500">
          Si lo habilitás, una persona del equipo de MiONG puede pedir un acceso de solo lectura de hasta una hora, siempre con un motivo, para ayudarte a resolver un problema. Cada acceso queda registrado acá.
        </p>
      </div>
      <SoporteForm enabled={enabled} grants={views} />
    </div>
  );
}
