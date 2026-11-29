"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import type { LeadRow } from "@/app/admin/leads-lista/actions";
import { channelLabel, displayName, profileName, statusLabel } from "@/lib/leads/labels";
import { buildLeadsQuery, relativeTime } from "@/lib/leads/query";

const PAGE_SIZE = 25;

const STATUS_STYLE: Record<string, string> = {
  nuevo: "bg-sky-100 text-sky-900",
  calificando: "bg-amber-100 text-amber-900",
  calificado: "bg-emerald-100 text-emerald-900",
  handoff: "bg-orange-100 text-orange-900",
  en_seguimiento: "bg-violet-100 text-violet-900",
  fuera: "bg-neutral-200 text-neutral-700",
  socio: "bg-emerald-200 text-emerald-950",
};

const CLASSIFICATION_LABEL: Record<string, string> = {
  calificado: "Calificado",
  falta_requisito: "Falta requisito",
  fuera: "Fuera",
  consulta: "Consulta",
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status] ?? "bg-neutral-100 text-neutral-800"}`}>
      {statusLabel(status)}
    </span>
  );
}

function ChannelBadge({ source }: { source: string | null }) {
  return (
    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs">{channelLabel(source)}</span>
  );
}

const classif = (c: string | null) => (c ? (CLASSIFICATION_LABEL[c] ?? c) : "—");

export function LeadsTable({
  rows,
  total,
  page,
  // Punto de integración del drawer (Task 5).
  onSelect = () => {},
}: {
  rows: LeadRow[];
  total: number;
  page: number;
  onSelect?: (leadId: string) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  if (total === 0) {
    return (
      <p className="rounded-md border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-600">
        No hay leads con estos filtros
      </p>
    );
  }

  const from = rows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = rows.length === 0 ? 0 : from + rows.length - 1;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function goto(p: number) {
    const qs = buildLeadsQuery(Object.fromEntries(sp.entries()), { page: String(p) });
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <div className="space-y-3">
      {rows.length === 0 && (
        <p className="rounded-md border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-600">
          Esta página no tiene resultados. Volvé a la anterior.
        </p>
      )}
      {/* Desktop */}
      <table className={`${rows.length === 0 ? "!hidden" : "hidden"} w-full text-left text-sm md:table`}>
        <thead className="border-b border-neutral-200 text-xs text-neutral-600">
          <tr>
            <th scope="col" className="py-2 pr-3 font-medium">Nombre</th>
            <th scope="col" className="py-2 pr-3 font-medium">Canal</th>
            <th scope="col" className="py-2 pr-3 font-medium">Estado</th>
            <th scope="col" className="py-2 pr-3 font-medium">Clasificación</th>
            <th scope="col" className="py-2 pr-3 font-medium">Asignado</th>
            <th scope="col" className="py-2 font-medium">Creado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-neutral-100 hover:bg-neutral-50">
              <td className="py-2 pr-3">
                <button
                  type="button"
                  onClick={() => onSelect(r.id)}
                  className="font-medium text-left hover:underline"
                >
                  {displayName(r.contact)}
                </button>
              </td>
              <td className="py-2 pr-3"><ChannelBadge source={r.channel_source} /></td>
              <td className="py-2 pr-3"><StatusBadge status={r.status} /></td>
              <td className="py-2 pr-3">{classif(r.classification)}</td>
              <td className="py-2 pr-3">{profileName(r.assignee)}</td>
              <td className="py-2 text-neutral-600">{relativeTime(r.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Mobile */}
      <ul className="space-y-2 md:hidden">
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onSelect(r.id)}
              className="w-full rounded-md border border-neutral-200 p-3 text-left hover:bg-neutral-50"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{displayName(r.contact)}</span>
                <span className="text-xs text-neutral-600">{relativeTime(r.created_at)}</span>
              </span>
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <ChannelBadge source={r.channel_source} />
                <StatusBadge status={r.status} />
                <span className="text-xs text-neutral-600">{classif(r.classification)}</span>
              </span>
              <span className="mt-1 block text-xs text-neutral-600">{profileName(r.assignee)}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between text-sm">
        <p className="text-neutral-600">{from}–{to} de {total}</p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => goto(page - 1)}
            className="rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-50"
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={page >= lastPage}
            onClick={() => goto(page + 1)}
            className="rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-50"
          >
            Siguiente
          </button>
        </div>
      </div>
    </div>
  );
}
