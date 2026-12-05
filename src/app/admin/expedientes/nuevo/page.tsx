import Link from "next/link";
import { redirect } from "next/navigation";
import {
  CaseForm,
  type CaseCreateValues,
} from "@/components/admin/expedientes/case-form";
import { createCase } from "../actions";
import { requirePermission } from "@/lib/auth/roles";
import { listDoctors } from "../../medicos/actions";
import { listMembers } from "../../socios/actions";

export const dynamic = "force-dynamic";

export default async function NuevoExpedientePage() {
  await requirePermission("expedientes.todos");
  const [doctors, members] = await Promise.all([
    listDoctors({ active: true }),
    listMembers(),
  ]);

  async function onSubmit(values: CaseCreateValues) {
    "use server";
    const res = await createCase(values);
    if (res.ok && res.caseId) redirect(`/admin/expedientes/${res.caseId}`);
    return { ok: res.ok, error: res.error };
  }

  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/admin/expedientes" className="text-sm text-neutral-500 hover:underline">
        ← Trámites REPROCANN
      </Link>
      <h1 className="text-lg font-semibold">Nuevo trámite REPROCANN</h1>
      <CaseForm
        doctors={doctors.map((d) => ({ id: d.id, label: d.full_name }))}
        members={members.map((m) => ({ id: m.id, label: `${m.last_name}, ${m.first_name}` }))}
        onSubmit={onSubmit}
      />
    </div>
  );
}
