import { requirePermission } from "@/lib/auth/roles";
import { defaultDomainDeps, listDomains } from "@/lib/domains/service";
import { hostConfigFromEnv } from "@/lib/tenant/host";
import { getOngTenant } from "@/lib/tenant/current";
import { DomainsTable } from "./domains-table";

export const dynamic = "force-dynamic";

export default async function DominiosPage() {
  const { tenantId } = await requirePermission("dominios");
  // El proveedor sirve para soltar los pendientes vencidos; si no está configurado, igual se lista.
  let provider;
  try {
    provider = defaultDomainDeps().provider;
  } catch {
    provider = undefined;
  }
  const [tenant, domains] = await Promise.all([getOngTenant(), listDomains(tenantId, { provider })]);
  const fixedHost = `${tenant.slug}.${hostConfigFromEnv().rootDomain}`;
  return <DomainsTable domains={domains} fixedHost={fixedHost} />;
}
