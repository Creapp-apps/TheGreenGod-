import { loginEmailOf } from "@/lib/identity/users";
import { requirePlatformAdmin } from "@/lib/platform/auth";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { platformSignOut } from "./login/actions";
import { PlatformCard } from "./platform-card";

// Panel vacío (Task 11): todavía sin datos de ninguna ONG.
export default async function PlatformHomePage() {
  const admin = await requirePlatformAdmin();
  const email = await loginEmailOf(PLATFORM_TENANT_ID, admin.id);
  return (
    <PlatformCard title="Panel de plataforma" subtitle={email ?? undefined}>
      <div className="grid gap-4">
        <p className="text-center text-sm text-pub-muted">Rol: {admin.role}</p>
        <form action={platformSignOut}>
          <button
            type="submit"
            className="min-h-[51px] w-full rounded-full bg-m-primary px-8 py-4 text-base font-semibold text-white hover:bg-m-primary-dark"
          >
            Salir
          </button>
        </form>
      </div>
    </PlatformCard>
  );
}
