import { requirePermission } from "@/lib/auth/roles";
import { listDomains } from "@/lib/domains/service";
import { hostConfigFromEnv } from "@/lib/tenant/host";
import { getOngTenant } from "@/lib/tenant/current";
import { DomainsTable } from "./domains-table";

export const dynamic = "force-dynamic";

export default async function DominiosPage() {
  const { tenantId } = await requirePermission("dominios");
  const [tenant, domains] = await Promise.all([getOngTenant(), listDomains(tenantId)]);
  const fixedHost = `${tenant.slug}.${hostConfigFromEnv().rootDomain}`;
  return <DomainsTable domains={domains} fixedHost={fixedHost} />;
}
