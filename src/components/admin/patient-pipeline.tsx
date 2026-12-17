import Link from "next/link";
import { BadgeCheck, CalendarCheck, FileCheck, Hourglass, UserPlus } from "lucide-react";
import { AltaCard } from "@/components/admin/alta-dialog";
import type { Pipeline, PipelineItem, PipelineStage } from "@/lib/admin/pipeline";

const COLS: { stage: PipelineStage; title: string; hint: string; Icon: typeof Hourglass; box: string; head: string; chip: string; empty: string; breathe?: boolean }[] = [
  { stage: "verificar", title: "Por verificar", hint: "Pagaron; la médica aún no confirmó", Icon: Hourglass, box: "border-amber-400 bg-amber-50", head: "text-amber-950", chip: "bg-amber-400 text-amber-950", empty: "Nada esperando verificación.", breathe: true },
  { stage: "confirmado", title: "Confirmados", hint: "Pago verificado; falta la consulta", Icon: CalendarCheck, box: "border-sky-400 bg-sky-50", head: "text-sky-950", chip: "bg-sky-500 text-white", empty: "No hay consultas por realizar." },
  { stage: "alta", title: "Listos para el alta", hint: "Consulta realizada; falta asociarlos", Icon: UserPlus, box: "border-emerald-500 bg-emerald-50", head: "text-emerald-950", chip: "bg-emerald-600 text-white", empty: "Nadie esperando el alta.", breathe: true },
];

function hrefFor(_i: PipelineItem, day: string): string {
  return `/admin/turnos?fecha=${day}`;
}

/** Seguimiento de pacientes de punta a punta: pago a verificar → confirmado → consulta realizada, lista para el alta. */
export function PatientPipeline({ data, tz, signedCount = 0 }: { data: Pipeline; tz: string; signedCount?: number }) {
  const when = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  return (
    <section aria-label="Seguimiento de pacientes" className="space-y-3">
      <div className="flex items-center gap-2">
        <BadgeCheck className="size-5 text-neutral-700" aria-hidden="true" />
        <h2 className="text-lg font-semibold">Seguimiento de pacientes</h2>
        <span className="flex items-center gap-1.5 text-xs text-neutral-500">
          <span className="size-2 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" /> En vivo
        </span>
        {signedCount > 0 && (
          <Link
            href="/admin/incorporacion"
            title="Personas que ya firmaron la declaración jurada y siguen abiertas en Incorporación"
            className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-200"
          >
            <FileCheck className="size-3.5" aria-hidden="true" />
            <span className="tabular-nums">{signedCount}</span> con DJ firmada, falta el alta
          </Link>
        )}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {COLS.map(({ stage, title, hint, Icon, box, head, chip, empty, breathe }) => {
          const items = data[stage];
          return (
            <div key={stage} className={`space-y-3 rounded-2xl border-2 p-4 ${box} ${breathe && items.length > 0 ? (stage === "alta" ? "tgg-breathe-emerald" : "tgg-breathe-amber") : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className={`flex items-center gap-2 font-bold ${head}`}>
                    <Icon className="size-4" aria-hidden="true" /> {title}
                  </h3>
                  <p className="text-xs text-neutral-600">{hint}</p>
                </div>
                <span className={`min-w-8 rounded-full px-2.5 py-1 text-center text-sm font-bold tabular-nums ${chip}`}>{items.length}</span>
              </div>
              {items.length === 0 ? (
                <p className="rounded-xl bg-white/70 px-3 py-4 text-center text-sm text-neutral-500">{empty}</p>
              ) : (
                <ul className="space-y-2">
                  {items.map((i) => (
                    <li key={i.id}>
                      {i.stage === "alta" ? (
                        <AltaCard appointmentId={i.id} patient={i.patient} subtitle={`${i.doctor} · ${when.format(new Date(i.startsAt))}`} />
                      ) : (
                        <Link href={hrefFor(i, ymd.format(new Date(i.startsAt)))} className="block rounded-xl border border-white bg-white px-3 py-2.5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                          <span className="block truncate text-sm font-semibold">{i.patient}</span>
                          <span className="block truncate text-xs text-neutral-600">
                            {i.doctor} · <span className="capitalize">{when.format(new Date(i.startsAt))}</span>
                          </span>
                          {i.stage === "verificar" && !i.hasProof && <span className="mt-1 inline-block text-xs text-amber-800">Sin comprobante adjunto</span>}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
