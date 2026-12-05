import Link from "next/link";
import { UrlSegmented } from "@/components/admin/ui/segmented";
import { listDoctors } from "./actions";
import { canProfile, requirePermission } from "@/lib/auth/roles";
import { DoctorsTable } from "@/components/admin/medicos/doctors-table";

export const dynamic = "force-dynamic";

const TABS: { label: string; value?: "activo" | "inactivo" }[] = [
  { label: "Todos" },
  { label: "Activos", value: "activo" },
  { label: "Inactivos", value: "inactivo" },
];

export default async function MedicosPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; q?: string }>;
}) {
  const profile = await requirePermission("medicos.ver");
  const canManage = canProfile(profile, "medicos.gestionar");
  const { estado, q } = await searchParams;
  const status = estado === "activo" || estado === "inactivo" ? estado : undefined;
  const doctors = await listDoctors({
    active: status === undefined ? undefined : status === "activo",
    q,
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold">Médicos</h1>
        {canManage && (
          <Link href="/admin/ajustes/roles" className="text-sm text-neutral-600 underline hover:text-neutral-900">
            Para sumar un médico, creá un usuario con rol Médico
          </Link>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <UrlSegmented
          param="estado"
          aria-label="Estado"
          options={TABS.map((t) => ({ value: t.value ?? "", label: t.label }))}
        />
        <form className="ml-auto flex gap-2" action="/admin/medicos">
          {status && <input type="hidden" name="estado" value={status} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Buscar por nombre, especialidad o REFEPS"
            className="w-72 rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900"
          />
          <button
            type="submit"
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
          >
            Buscar
          </button>
        </form>
      </div>

      <DoctorsTable doctors={doctors} />
    </div>
  );
}
