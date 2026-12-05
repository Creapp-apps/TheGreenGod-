import Link from "next/link";
import { notFound } from "next/navigation";
import { getCase } from "../actions";
import { CasePanel } from "@/components/admin/expedientes/case-panel";
import { CaseStatusBadge } from "@/components/admin/expedientes/cases-table";

export const dynamic = "force-dynamic";

export default async function ExpedienteDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const c = await getCase(id);
  if (!c) notFound();

  const patient = c.contact?.display_name || c.contact?.email || c.contact?.phone || "Sin nombre";

  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/expedientes" className="text-sm text-neutral-500 hover:underline">
        ← Trámites REPROCANN
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">{patient}</h1>
        <CaseStatusBadge status={c.status} />
      </div>

      <CasePanel c={c} />
    </div>
  );
}
