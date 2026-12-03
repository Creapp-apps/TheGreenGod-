import Link from "next/link";
import { DoctorForm } from "@/components/admin/medicos/doctor-form";
import { createDoctor, type DoctorInput } from "../actions";
import { requirePermission } from "@/lib/auth/roles";

export default async function NuevoMedicoPage() {
  await requirePermission("medicos.gestionar");
  async function onSubmit(values: DoctorInput) {
    "use server";
    return createDoctor(values);
  }

  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/admin/medicos" className="text-sm text-neutral-500 hover:underline">
        ← Médicos
      </Link>
      <h1 className="text-lg font-semibold">Nuevo médico</h1>
      <DoctorForm mode="alta" onSubmit={onSubmit} />
    </div>
  );
}
