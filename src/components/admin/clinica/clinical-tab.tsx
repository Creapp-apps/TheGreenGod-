"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ClipboardList, FileText, History, Loader2, Paperclip, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import {
  getAttachmentUrl,
  importAppointmentIntake,
  removeAttachment,
  saveAdmission,
  type ClinicalFile,
  type Evolution,
} from "@/app/admin/clinica/actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { followUpStatus, type FollowUpStatus } from "@/lib/clinica/logic";
import { cn } from "@/lib/utils";
import { EvolutionDialog } from "./evolution-dialog";
import { clinicaError, fmtDateTime, fmtDay, ghostBtn, inputCls, labelCls, primaryBtn } from "./messages";

const FOLLOW_TONE: Record<FollowUpStatus, string> = {
  vencido: "bg-red-100 text-red-700",
  por_vencer: "bg-amber-100 text-amber-800",
  ok: "bg-emerald-100 text-emerald-800",
  sin_fecha: "bg-neutral-100 text-neutral-600",
};
const FOLLOW_LABEL: Record<FollowUpStatus, string> = { vencido: "Control vencido", por_vencer: "Control próximo", ok: "Control", sin_fecha: "" };

const FIELD_LABEL: Record<string, string> = {
  title: "Título",
  evolved_on: "Fecha",
  eva_score: "EVA",
  adverse_effects: "Efectos adversos",
  notes: "Notas",
  next_follow_up_on: "Próximo control",
  template_data: "Datos de plantilla",
};

function Chip({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", className)}>{children}</span>;
}

const show = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

function AdmissionDialog({ memberId, admission, onClose }: { memberId: string; admission: ClinicalFile["admission"]; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({
    diagnosis: admission?.diagnosis ?? "",
    medications: admission?.medications ?? "",
    baseline_qol: admission?.baseline_qol?.toString() ?? "",
    baseline_pain_avg: admission?.baseline_pain_avg?.toString() ?? "",
    baseline_pain_worst: admission?.baseline_pain_worst?.toString() ?? "",
    notes: admission?.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <AnimatedModal onClose={onClose} label="Admisión" maxWidth="max-w-xl" busy={pending}>
      {(close) => (
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const res = await saveAdmission(memberId, f);
              if (!res.ok) return setError(clinicaError(res.error));
              close(() => router.refresh());
            });
          }}
        >
          <div className="flex items-start justify-between">
            <h2 className="text-lg font-semibold">Admisión</h2>
            <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          <label className="block">
            <span className={labelCls}>Diagnóstico / patología</span>
            <textarea rows={3} value={f.diagnosis} onChange={set("diagnosis")} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Medicación actual</span>
            <textarea rows={3} value={f.medications} onChange={set("medications")} className={inputCls} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className={labelCls}>Calidad de vida (0–100)</span>
              <input type="number" min={0} max={100} value={f.baseline_qol} onChange={set("baseline_qol")} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Dolor promedio (0–10)</span>
              <input type="number" min={0} max={10} step={0.5} value={f.baseline_pain_avg} onChange={set("baseline_pain_avg")} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Peor dolor (0–10)</span>
              <input type="number" min={0} max={10} step={0.5} value={f.baseline_pain_worst} onChange={set("baseline_pain_worst")} className={inputCls} />
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Notas</span>
            <textarea rows={4} value={f.notes} onChange={set("notes")} className={inputCls} />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} disabled={pending} className={ghostBtn}>
              Cancelar
            </button>
            <button type="submit" disabled={pending} className={primaryBtn}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Guardar admisión
            </button>
          </div>
        </form>
      )}
    </AnimatedModal>
  );
}

function EvolutionCard({ e, file, today, onEdit }: { e: Evolution; file: ClinicalFile; today: string; onEdit: (e: Evolution) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = followUpStatus(e.next_follow_up_on, today);
  const tpl = file.templates.find((t) => t.id === e.template_id);
  const own = file.canWrite && !!e.doctor_id && e.doctor_id === file.myDoctorId;

  function openFile(path: string) {
    start(async () => {
      const r = await getAttachmentUrl(e.id, path);
      if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer");
      else setError(clinicaError(r.error));
    });
  }
  function remove(path: string) {
    start(async () => {
      const r = await removeAttachment(e.id, path);
      if (r.ok) router.refresh();
      else setError(clinicaError(r.error));
    });
  }

  return (
    <li className="relative space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs text-neutral-500">
            {fmtDay(e.evolved_on)}
            {e.doctor_name && ` · ${e.doctor_name}`}
            {` · escrito el ${fmtDateTime(e.created_at)}`}
          </p>
          <h3 className="font-semibold">{e.title}</h3>
        </div>
        {own && (
          <button type="button" onClick={() => onEdit(e)} className="rounded-lg p-2 text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900" aria-label={`Editar ${e.title}`}>
            <Pencil className="size-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {e.eva_score != null && <Chip className="bg-neutral-100 text-neutral-700">Dolor {e.eva_score}/10</Chip>}
        {e.improvement_percent != null && (
          <Chip className={e.improvement_percent >= 0 ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}>
            {e.improvement_percent >= 0 ? "Mejoría" : "Empeoró"} {Math.abs(e.improvement_percent)}%
          </Chip>
        )}
        {st !== "sin_fecha" && (
          <Chip className={FOLLOW_TONE[st]}>
            {FOLLOW_LABEL[st]}: {fmtDay(e.next_follow_up_on)}
          </Chip>
        )}
        {e.ai_summary && (
          <Chip className="bg-violet-100 text-violet-800">
            <Sparkles className="mr-1 size-3" aria-hidden="true" /> Resumen con IA
          </Chip>
        )}
      </div>

      {e.notes && <p className="whitespace-pre-wrap text-sm">{e.notes}</p>}
      {e.adverse_effects && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="font-medium">Efectos adversos:</span> {e.adverse_effects}
        </p>
      )}
      {tpl && Object.keys(e.template_data).length > 0 && (
        <dl className="grid gap-x-4 gap-y-1 rounded-lg bg-neutral-50 p-3 text-sm sm:grid-cols-2">
          {tpl.fields.map((f) =>
            e.template_data[f.id] === undefined ? null : (
              <div key={f.id}>
                <dt className="text-xs text-neutral-500">{f.label}</dt>
                <dd>{f.type === "checkbox" ? (e.template_data[f.id] ? "Sí" : "No") : show(e.template_data[f.id])}</dd>
              </div>
            ),
          )}
        </dl>
      )}

      {e.attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {e.attachments.map((a) => (
            <li key={a.path} className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white py-1 pl-3 pr-1 text-xs">
              <button type="button" onClick={() => openFile(a.path)} disabled={pending} className="inline-flex items-center gap-1.5 hover:underline">
                <Paperclip className="size-3.5" aria-hidden="true" /> {a.name}
              </button>
              {file.canWrite && own && (
                <button type="button" onClick={() => remove(a.path)} disabled={pending} aria-label={`Quitar ${a.name}`} className="rounded-full p-1 text-neutral-400 hover:bg-red-50 hover:text-red-700">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}

      {e.edit_history.length > 0 && (
        <div>
          <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1.5 text-xs text-neutral-500 hover:text-neutral-900">
            <History className="size-3.5" aria-hidden="true" /> Historial de cambios ({e.edit_history.length})
          </button>
          {open && (
            <ul className="mt-2 space-y-2 border-l-2 border-neutral-200 pl-3 text-xs text-neutral-600">
              {e.edit_history.map((h, i) => (
                <li key={i}>
                  <p className="font-medium">
                    {new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(h.at))}
                    {h.name && ` · ${h.name}`}
                  </p>
                  {Object.entries(h.changes).map(([k, c]) => (
                    <p key={k}>
                      {FIELD_LABEL[k] ?? k}: <span className="line-through">{show(c.from)}</span> → {show(c.to)}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export function ClinicalTab({ memberId, file, today }: { memberId: string; file: ClinicalFile; today: string }) {
  const [admOpen, setAdmOpen] = useState(false);
  const [evo, setEvo] = useState<{ edit?: Evolution } | null>(null);
  const a = file.admission;
  const router = useRouter();
  const [importing, startImport] = useTransition();
  const [importError, setImportError] = useState<string | null>(null);
  function importIntake() {
    setImportError(null);
    startImport(async () => {
      const r = await importAppointmentIntake(memberId);
      if (r.ok) router.refresh();
      else setImportError(clinicaError(r.error));
    });
  }

  return (
    <div className="space-y-6">
      {file.transfers.length > 0 && (
        <section role="note" className="space-y-1 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950">
          <h2 className="font-semibold">Paciente trasladado</h2>
          <ul className="space-y-0.5">
            {file.transfers.map((t, i) => (
              <li key={i}>
                {fmtDateTime(t.at)} · {t.from_name ? `de ${t.from_name} ` : ""}a {t.to_name ?? "otro médico"}
                {t.by_name ? ` · por ${t.by_name}` : ""}
              </li>
            ))}
          </ul>
          <p className="text-xs text-sky-900">Toda la historia anterior sigue acá: cada evolución muestra quién la escribió y cuándo.</p>
        </section>
      )}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ClipboardList className="size-4" aria-hidden="true" /> Admisión
          </h2>
          {file.canWrite && (
            <div className="flex flex-wrap items-center gap-2">
              {file.intakePending && (
                <button type="button" disabled={importing} onClick={importIntake} className={ghostBtn}>
                  {importing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ClipboardList className="size-4" aria-hidden="true" />} Importar ficha del turno
                </button>
              )}
              <button type="button" onClick={() => setAdmOpen(true)} className={ghostBtn}>
                <Pencil className="size-4" aria-hidden="true" /> {a ? "Editar admisión" : "Completar admisión"}
              </button>
            </div>
          )}
        </div>
        {importError && <p role="alert" className="text-sm text-red-600">{importError}</p>}
        {a ? (
          <dl className="grid gap-3 rounded-2xl border border-neutral-200/70 bg-neutral-50/60 p-4 text-sm sm:grid-cols-3">
            <div className="sm:col-span-3">
              <dt className="text-xs text-neutral-500">Diagnóstico / patología</dt>
              <dd className="whitespace-pre-wrap">{show(a.diagnosis)}</dd>
            </div>
            <div className="sm:col-span-3">
              <dt className="text-xs text-neutral-500">Medicación actual</dt>
              <dd className="whitespace-pre-wrap">{show(a.medications)}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Calidad de vida base</dt>
              <dd>{a.baseline_qol == null ? "—" : `${a.baseline_qol}/100`}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Dolor promedio base</dt>
              <dd>{a.baseline_pain_avg == null ? "—" : `${a.baseline_pain_avg}/10`}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Peor dolor base</dt>
              <dd>{a.baseline_pain_worst == null ? "—" : `${a.baseline_pain_worst}/10`}</dd>
            </div>
            {a.notes && (
              <div className="sm:col-span-3">
                <dt className="text-xs text-neutral-500">Notas</dt>
                <dd className="whitespace-pre-wrap">{a.notes}</dd>
              </div>
            )}
          </dl>
        ) : (
          <p className="text-sm italic text-neutral-500">Todavía no se cargó la admisión de este socio.</p>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileText className="size-4" aria-hidden="true" /> Evoluciones
          </h2>
          {file.canWrite && file.hasSignature && (
            <button type="button" onClick={() => setEvo({})} className={primaryBtn}>
              <Plus className="size-4" aria-hidden="true" /> Nueva evolución
            </button>
          )}
        </div>
        {file.canWrite && !file.hasSignature && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">Para registrar evoluciones y emitir documentos primero cargá tu firma profesional.</span>
            <Link href="/admin/configuracion?tab=firma" className={ghostBtn}>
              Cargar mi firma
            </Link>
          </div>
        )}
        {file.evolutions.length === 0 ? (
          <p className="text-sm italic text-neutral-500">Sin evoluciones registradas.</p>
        ) : (
          <ul className="space-y-3">
            {file.evolutions.map((e) => (
              <EvolutionCard key={e.id} e={e} file={file} today={today} onEdit={(x) => setEvo({ edit: x })} />
            ))}
          </ul>
        )}
      </section>

      {admOpen && <AdmissionDialog memberId={memberId} admission={a} onClose={() => setAdmOpen(false)} />}
      {evo && (
        <EvolutionDialog
          key={evo.edit?.id ?? "new"}
          memberId={memberId}
          today={today}
          templates={file.templates}
          aiEnabled={file.aiEnabled}
          evolution={evo.edit}
          onClose={() => setEvo(null)}
        />
      )}
    </div>
  );
}
