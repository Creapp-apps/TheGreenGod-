import { getAssignableUsers, getLeads } from "./actions";
import { parseLeadFilters } from "@/lib/leads/filters";
import { LeadsFilters } from "@/components/admin/leads/leads-filters";
import { LeadsTable } from "@/components/admin/leads/leads-table";

export const dynamic = "force-dynamic";

export default async function LeadsListaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const filters = parseLeadFilters(await searchParams);
  const [{ rows, total, page }, users] = await Promise.all([
    getLeads(filters),
    getAssignableUsers(),
  ]);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Leads</h1>
      <LeadsFilters users={users} />
      <LeadsTable rows={rows} total={total} page={page} />
    </div>
  );
}
