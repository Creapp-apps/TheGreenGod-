import Link from "next/link";
import { Plus } from "lucide-react";
import { listMembers } from "./actions";
import { MembersTable } from "@/components/admin/socios/members-table";
import { cn } from "@/lib/utils";
import type { MemberStatus } from "@/lib/socios/types";

export const dynamic = "force-dynamic";

const TABS: { label: string; value?: MemberStatus }[] = [
  { label: "Todos" },
  { label: "Activos", value: "activo" },
  { label: "Inactivos", value: "inactivo" },
];

export default async function SociosPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; q?: string }>;
}) {
  const { estado, q } = await searchParams;
  const status: MemberStatus | undefined =
    estado === "activo" || estado === "inactivo" ? estado : undefined;
  const members = await listMembers({ status, q });

  const href = (value?: MemberStatus) => {
    const p = new URLSearchParams();
    if (value) p.set("estado", value);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `/admin/socios?${qs}` : "/admin/socios";
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold">Socios</h1>
        <Link
          href="/admin/socios/nuevo"
          className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
        >
          <Plus className="size-4" />
          Nuevo socio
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
        <form className="ml-auto flex gap-2" action="/admin/socios">
          {status && <input type="hidden" name="estado" value={status} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Buscar por nombre, DNI o email"
            className="w-64 rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900"
          />
          <button
            type="submit"
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
          >
            Buscar
          </button>
        </form>
      </div>

      <MembersTable members={members} />
    </div>
  );
}
