import Link from "next/link";
import { Plus } from "lucide-react";
import { listCases } from "./actions";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { listDoctors } from "../medicos/actions";
import { CasesTable } from "@/components/admin/expedientes/cases-table";
import { CASE_STATUS_LABEL } from "@/components/admin/expedientes/labels";
import { CASE_STATUSES, type CaseStatus } from "@/lib/expedientes/types";
import { getClubTz } from "@/lib/time/zone";
import { Select } from "@/components/admin/ui/select";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { todayInTz } from "@/lib/expedientes/dates";

export const dynamic = "force-dynamic";

const EXPIRING_DAYS = 90;

export default async function ExpedientesPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; q?: string; porvencer?: string }>;
}) {
  const profile = await requireAnyPermission("expedientes.todos", "expedientes.propios");
  const canCreate = canProfile(profile, "expedientes.todos");
  const { estado, q, porvencer } = await searchParams;
  const status = CASE_STATUSES.find((s) => s === estado) as CaseStatus | undefined;
  const expiring = porvencer === "1";

  let expiringBefore: string | undefined;
  if (expiring) {
    const today = todayInTz(new Date(), await getClubTz());
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + EXPIRING_DAYS);
    expiringBefore = d.toISOString().slice(0, 10);
  }

  const [cases, doctors] = await Promise.all([
    listCases({ status, q, expiringBefore }),
    listDoctors(),
  ]);
  const doctorNames = Object.fromEntries(doctors.map((d) => [d.id, d.full_name]));

  const input =
    "rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Link href="/admin/socios" className="text-sm text-neutral-500 hover:underline">
            ← Socios
          </Link>
          <h1 className="text-lg font-semibold">Trámites REPROCANN</h1>
        </div>
        {canCreate && (
        <Link
            href="/admin/expedientes/nuevo"
            className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            <Plus className="size-4" />
            Nuevo trámite
          </Link>
        )}
      </div>

      <form action="/admin/expedientes" className="flex flex-wrap items-center gap-2">
        <Select
          name="estado"
          aria-label="Estado"
          className="w-52"
          defaultValue={status ?? ""}
          options={[
            { value: "", label: "Todos los estados" },
            ...CASE_STATUSES.map((st) => ({ value: st, label: CASE_STATUS_LABEL[st] })),
          ]}
        />
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por nombre, email o teléfono"
          className={`w-64 ${input}`}
        />
        <Checkbox
          name="porvencer"
          value="1"
          defaultChecked={expiring}
          label={`Vencen en ${EXPIRING_DAYS} días`}
        />
        <button
          type="submit"
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
        >
          Filtrar
        </button>
      </form>

      <CasesTable cases={cases} doctorNames={doctorNames} />
    </div>
  );
}
