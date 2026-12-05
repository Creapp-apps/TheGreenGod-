import Link from "next/link";
import { listTenants, type TenantStatus } from "@/lib/platform/admin";
import { can, requirePlatformCapability } from "@/lib/platform/capabilities";
import { TenantList } from "@/components/plataforma/tenant-list";

export const dynamic = "force-dynamic";
export const metadata = { title: "ONG" };

const STATUSES: readonly string[] = ["provisioning", "active", "suspended", "cancelled"];

export default async function PlatformHomePage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const admin = await requirePlatformCapability("tenants:read");
  const { estado } = await searchParams;
  const filter = estado && STATUSES.includes(estado) ? (estado as TenantStatus) : "todas";
  const tenants = await listTenants();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">Organizaciones</h1>
        {can(admin.role, "tenants:write") ? (
          <Link href="/plataforma/ong/nueva" className="rounded-full bg-m-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-m-primary-dark">
            Nueva ONG
          </Link>
        ) : null}
      </div>
      <TenantList tenants={tenants} filter={filter} />
    </>
  );
}
