import Link from "next/link";
import { Plus } from "lucide-react";
import { listDoctors } from "./actions";
import { DoctorsTable } from "@/components/admin/medicos/doctors-table";
import { cn } from "@/lib/utils";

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
  const { estado, q } = await searchParams;
  const status = estado === "activo" || estado === "inactivo" ? estado : undefined;
  const doctors = await listDoctors({
    active: status === undefined ? undefined : status === "activo",
    q,
  });

  const href = (value?: string) => {
    const p = new URLSearchParams();
    if (value) p.set("estado", value);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/admin/medicos?${qs}` : "/admin/medicos";
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold">Médicos</h1>
        <Link
          href="/admin/medicos/nuevo"
          className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
        >
          <Plus className="size-4" />
          Nuevo médico
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <nav className="flex gap-1">
          {TABS.map((t) => (
            <Link
              key={t.label}
              href={href(t.value)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm hover:bg-neutral-100",
                status === t.value && "bg-neutral-100 font-medium",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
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
