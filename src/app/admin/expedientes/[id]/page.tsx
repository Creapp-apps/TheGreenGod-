import Link from "next/link";
import { notFound } from "next/navigation";
import { getCase } from "../actions";
import { CaseActions } from "@/components/admin/expedientes/case-actions";
import { CaseEventsLog } from "@/components/admin/expedientes/case-events-log";
import { CaseTimeline } from "@/components/admin/expedientes/case-timeline";
import { CaseStatusBadge } from "@/components/admin/expedientes/cases-table";
import { formatCaseDate } from "@/components/admin/expedientes/labels";
import { isSafeHttpUrl } from "@/lib/turnos/url";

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
        ← Expedientes
      </Link>

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">{patient}</h1>
        <CaseStatusBadge status={c.status} />
      </div>

      <CaseTimeline current={c.status} />

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-neutral-500">Contacto</dt>
          <dd>{[c.contact?.email, c.contact?.phone].filter(Boolean).join(" · ") || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Socio</dt>
          <dd>
            {c.member ? (
              <Link href={`/admin/socios/${c.member.id}`} className="hover:underline">
                {c.member.last_name}, {c.member.first_name}
              </Link>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Médico</dt>
          <dd>
            {c.doctor ? (
              <Link href={`/admin/medicos/${c.doctor.id}`} className="hover:underline">
                {c.doctor.full_name}
              </Link>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Turno</dt>
          <dd>
            {c.appointment?.starts_at
              ? new Date(c.appointment.starts_at).toLocaleString("es-AR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })
              : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Aprobado el</dt>
          <dd>{formatCaseDate(c.approved_at)}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Vigencia hasta</dt>
          <dd>{formatCaseDate(c.expires_at)}</dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Credencial</dt>
          <dd>
            {c.credential_url ? (
              isSafeHttpUrl(c.credential_url) ? (
                <a
                  href={c.credential_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 hover:underline"
                >
                  Abrir credencial
                </a>
              ) : (
                c.credential_url
              )
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Acciones</h2>
        <CaseActions key={c.updated_at} c={c} />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Historial y avisos</h2>
        <CaseEventsLog events={c.events} />
      </section>
    </div>
  );
}
