"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Circle, Loader2, Paperclip, UserPlus, X } from "lucide-react";
import { associateToOng, getAltaFile, type AltaFile } from "@/app/admin/turnos/alta-actions";
import { getAppointmentProofUrl } from "@/app/admin/turnos/actions";
import { CONSULT_STEPS } from "@/lib/turnos/consultation";
import { IntakeView } from "@/components/admin/turnos/intake-view";
import { WhatsappButton } from "@/components/admin/whatsapp-button";

const ERRORS: Record<string, string> = {
  faltan_datos: "Faltan el nombre o el DNI en la ficha del paciente.",
  dni_duplicado: "Ya existe un socio con ese DNI.",
  ya_socio: "Esta persona ya es socia.",
  no_encontrado: "No encontramos el turno.",
  members_quota_exceeded: "Llegaste al cupo de socios de tu plan.",
  error: "No se pudo asociar. Probá de nuevo.",
};

const dt = (iso: string) => new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Step({ done, title, detail }: { done: boolean; title: string; detail?: string }) {
  return (
    <li className="flex gap-3">
      {done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden="true" /> : <Circle className="mt-0.5 size-5 shrink-0 text-neutral-300" aria-hidden="true" />}
      <div>
        <p className={`text-sm font-semibold ${done ? "text-neutral-900" : "text-neutral-500"}`}>{title}</p>
        {detail && <p className="text-xs text-neutral-600">{detail}</p>}
      </div>
    </li>
  );
}

function Sheet({ appointmentId, onClose }: { appointmentId: string; onClose: () => void }) {
  const [file, setFile] = useState<AltaFile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [memberId, setMemberId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAltaFile(appointmentId)
      .then((f) => alive && setFile(f))
      .catch(() => alive && setFile(null));
    return () => {
      alive = false;
    };
  }, [appointmentId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function openProof() {
    const r = await getAppointmentProofUrl(appointmentId);
    if (r.ok) window.open(r.url, "_blank", "noopener,noreferrer");
    else setError("No se pudo abrir el comprobante.");
  }
  function associate() {
    setError(null);
    start(async () => {
      const r = await associateToOng(appointmentId);
      if (r.ok) setMemberId(r.memberId);
      else setError(ERRORS[r.error] ?? ERRORS.error);
    });
  }
  const done = memberId ?? file?.memberId ?? null;

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center p-4">
      <motion.div aria-hidden="true" className="absolute inset-0 bg-black/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} onClick={onClose} />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Recorrido del paciente"
        className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        initial={{ opacity: 0, y: 36, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.98 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-5 py-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Listo para el alta</p>
            <h2 className="text-xl font-semibold">{file?.patient ?? "Cargando…"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-5 py-4">
          {file === undefined && (
            <div className="grid h-40 place-items-center text-neutral-500">
              <Loader2 className="size-6 animate-spin" aria-label="Cargando" />
            </div>
          )}
          {file === null && <p role="alert" className="text-sm text-red-700">No se pudo cargar el recorrido del paciente.</p>}
          {file && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Recorrido</h3>
                <ol className="space-y-3">
                  <Step done title="Solicitó el turno desde la web" detail={`${dt(file.bookedAt)} · con ${file.doctor}, para el ${dt(file.startsAt)}`} />
                  <Step
                    done={!!file.proof}
                    title={file.proof ? "Adjuntó el comprobante de pago" : "Sin comprobante adjunto"}
                    detail={file.proof?.check ? `${file.proof.check.status === "verificado" ? "Revisión automática: verificado" : "Revisión automática: sin verificar"}${file.proof.check.monto ? ` · ${file.proof.check.monto}` : ""}` : undefined}
                  />
                  <Step done title="La médica verificó el pago y confirmó el turno" />
                  <Step done title="Consulta realizada" detail={file.consultation ? `${dt(file.consultation.at)} · ${file.doctor}` : undefined} />
                  <Step done={!!done} title="Alta en la ONG" detail={done ? "Ya es socia." : "Pendiente: falta asociarla."} />
                </ol>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Contacto y documentación</h3>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {file.phone && <span className="font-medium">{file.phone.replace("+549", "+54 9 ")}</span>}
                  <WhatsappButton phone={file.phone} label="Escribir por WhatsApp" />
                  {file.email && <span className="break-all text-neutral-600">{file.email}</span>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {file.proof && (
                    <button type="button" onClick={() => void openProof()} className="inline-flex items-center gap-2 rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50">
                      <Paperclip className="size-4" aria-hidden="true" /> Ver comprobante
                    </button>
                  )}
                  {file.intake && <IntakeView intake={file.intake} />}
                </div>
              </section>

              {file.consultation && (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold">Consulta de la médica</h3>
                  {CONSULT_STEPS.map((s) => {
                    const rows = s.fields.filter((f) => file.consultation?.values[f.id]);
                    if (!rows.length) return null;
                    return (
                      <div key={s.id} className="rounded-xl bg-neutral-50 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{s.title}</p>
                        <dl className="mt-1 space-y-1 text-sm">
                          {rows.map((f) => (
                            <div key={f.id}>
                              <dt className="inline text-neutral-500">{f.label}: </dt>
                              <dd className="inline whitespace-pre-line font-medium">{file.consultation?.values[f.id]}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>

        <div className="space-y-2 border-t border-neutral-200 px-5 py-4">
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          {done ? (
            <Link href={`/admin/socios/${done}`} className="flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-700">
              <CheckCircle2 className="size-5" aria-hidden="true" /> Ya es socia: ver su ficha
            </Link>
          ) : (
            <button
              type="button"
              disabled={!file || pending}
              onClick={associate}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-base font-semibold text-white shadow-md hover:bg-emerald-700 disabled:opacity-50"
            >
              {pending ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <UserPlus className="size-5" aria-hidden="true" />}
              Asociar a ONG
            </button>
          )}
          {!done && <p className="text-center text-xs text-neutral-500">Se crea el socio con los datos que completó, y su ficha y consulta pasan a la admisión clínica.</p>}
        </div>
      </motion.div>
    </div>
  );
}

/** Tarjeta de «Listos para el alta»: abre todo el recorrido del paciente y permite asociarlo a la ONG. */
export function AltaCard({ appointmentId, patient, subtitle }: { appointmentId: string; patient: string; subtitle: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block w-full rounded-xl border border-white bg-white px-3 py-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
        <span className="block truncate text-sm font-semibold">{patient}</span>
        <span className="block truncate text-xs text-neutral-600">{subtitle}</span>
        <span className="mt-1 inline-block text-xs font-semibold text-emerald-700">Ver recorrido y asociar →</span>
      </button>
      {typeof document !== "undefined" && createPortal(<AnimatePresence>{open && <Sheet appointmentId={appointmentId} onClose={() => setOpen(false)} />}</AnimatePresence>, document.body)}
    </>
  );
}
