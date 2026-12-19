import Link from "next/link";
import type { MemberRow } from "@/app/admin/socios/actions";
import { cn } from "@/lib/utils";
import { formatDispensa } from "@/lib/socios/last-order";
import { NavVeil } from "@/components/admin/ui/nav-veil";
import { Mail, Phone } from "lucide-react";
import { WhatsappPlantillasButton } from "@/components/admin/whatsapp-plantillas";
import { MemberActions } from "@/components/admin/socios/member-actions";
import { CaseStatusBadge } from "@/components/admin/expedientes/cases-table";
import type { CaseStatus } from "@/lib/expedientes/types";
import type { MemberStatus } from "@/lib/socios/types";
import { RowCheck, TransferBar, TransferProvider } from "@/components/admin/socios/transfer-selection";

const STATUS_BADGE: Record<MemberStatus, { label: string; className: string }> = {
  activo: { label: "Activo", className: "bg-green-100 text-green-700" },
  inactivo: { label: "Inactivo", className: "bg-neutral-100 text-neutral-600" },
  en_legajo: { label: "En legajo", className: "bg-sky-100 text-sky-800" },
};

export function StatusBadge({ status }: { status: MemberStatus }) {
  const { label, className } = STATUS_BADGE[status];
  return <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", className)}>{label}</span>;
}

const fmtDate = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

export function formatDate(iso: string | null) {
  return iso ? fmtDate.format(new Date(iso)) : "—";
}

export function formatFee(amount: number | null, period: "mensual" | "anual" | null) {
  if (amount == null) return "—";
  const money = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
  }).format(amount);
  return period ? `${money} / ${period === "mensual" ? "mes" : "año"}` : money;
}

export function initialsOf(first: string, last: string) {
  return `${first.trim().charAt(0)}${last.trim().charAt(0)}`.toUpperCase() || "?";
}

type CaseInfo = { status: CaseStatus; expires_at: string | null };

/** Lista de socios en filas tipo tarjeta: avatar, nombre, DNI, contacto, estado y acciones. */
export function MembersTable({
  members,
  cases = {},
  canEdit = true,
  canDelete = true,
  transfer,
}: {
  /** Solo Presidencia y Administración: con esto aparecen las casillas y la barra de traslado de pacientes. */
  transfer?: { doctors: { id: string; full_name: string }[]; treating: Record<string, string | null> } | null;
  members: MemberRow[];
  cases?: Record<string, CaseInfo>;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const showActions = canEdit || canDelete;
  if (members.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">
        No hay socios para mostrar.
      </p>
    );
  }
  const list = (
    <ul className="space-y-3">
      {members.map((m) => {
        const c = cases[m.contact_id];
        return (
          <li
            key={m.id}
            className={cn(
              "group relative flex items-center gap-4 rounded-2xl border border-neutral-200/70 bg-white px-4 py-3.5 shadow-sm transition-all duration-200",
              "hover:-translate-y-px hover:shadow-md",
              m.status !== "activo" && "bg-neutral-50/80",
            )}
          >
            {transfer && <RowCheck id={m.id} name={`${m.first_name} ${m.last_name}`} />}
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-neutral-100 text-sm font-semibold text-neutral-700">
              {initialsOf(m.first_name, m.last_name)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/socios/${m.id}`}
                  className="truncate font-semibold after:absolute after:inset-0 after:rounded-2xl"
                >
                  {m.last_name}, {m.first_name}
                  <NavVeil />
                </Link>
                {m.status !== "activo" && <StatusBadge status={m.status} />}
              </div>
              <p className="text-sm text-neutral-500">
                DNI {m.dni}
                {transfer && <> · {transfer.doctors.find((d) => d.id === transfer.treating[m.id])?.full_name ?? "Sin médico"}</>}
                {m.last_order_at && (
                  <span className="ml-2 inline-flex items-center rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800">
                    Última dispensa: {formatDispensa(m.last_order_at)}
                  </span>
                )}
              </p>
            </div>
            <div className="hidden min-w-0 items-center gap-4 text-sm text-neutral-600 md:flex">
              {m.phone && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Phone className="size-3.5 text-neutral-400" aria-hidden="true" /> {m.phone}
                  <WhatsappPlantillasButton phone={m.phone} nombre={m.first_name} compact label={`Escribir por WhatsApp a ${m.first_name}`} />
                </span>
              )}
              {m.email && (
                <span className="hidden min-w-0 items-center gap-1.5 truncate xl:inline-flex">
                  <Mail className="size-3.5 shrink-0 text-neutral-400" aria-hidden="true" /> {m.email}
                </span>
              )}
            </div>
            <div className="hidden w-32 shrink-0 justify-end sm:flex">
              {c ? (
                <span title={c.expires_at ? `Vence ${formatDate(c.expires_at)}` : undefined}>
                  <CaseStatusBadge status={c.status} />
                </span>
              ) : (
                <span className="text-xs text-neutral-400">Sin trámite</span>
              )}
            </div>
            {showActions && (
              <div className="relative z-10">
                <MemberActions memberId={m.id} name={`${m.first_name} ${m.last_name}`} showEdit={canEdit} canDelete={canDelete} compact />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
  if (!transfer) return list;
  return (
    <TransferProvider doctors={transfer.doctors} treating={transfer.treating} visibleIds={members.map((m) => m.id)}>
      <div className="space-y-3">
        <TransferBar />
        {list}
      </div>
    </TransferProvider>
  );
}
