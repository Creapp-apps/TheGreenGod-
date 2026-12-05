import Link from "next/link";
import type { CaseDetail } from "@/app/admin/expedientes/actions";
import { CaseActions } from "./case-actions";
import { CaseEventsLog } from "./case-events-log";
import { CaseTimeline } from "./case-timeline";
import { formatCaseDate } from "./labels";
import { isSafeHttpUrl } from "@/lib/turnos/url";

/** Cuerpo del trámite REPROCANN de una persona (línea de tiempo, datos, acciones e historial). */
export function CasePanel({ c, embedded = false }: { c: CaseDetail; embedded?: boolean }) {
  return (
    <div className="space-y-6">
      <CaseTimeline current={c.status} />

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {!embedded && (
          <>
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
          </>
        )}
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
