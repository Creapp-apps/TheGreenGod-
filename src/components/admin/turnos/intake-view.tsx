"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { ClipboardList, X } from "lucide-react";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { SECTIONS, type Intake } from "@/lib/turnos/intake";

/** Historia clínica / solicitud REPROCANN que completó el paciente al reservar. Solo lectura; datos de salud: no se copian a ningún otro lado. */
function IntakeSheet({ intake, onClose }: { intake: Intake; onClose: () => void }) {
  const v = intake.values ?? {};
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center p-4">
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25 }}
        onClick={onClose}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Ficha del paciente"
        className="relative flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        initial={{ opacity: 0, y: 36, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.98 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex items-center justify-between gap-3 border-b border-neutral-200 px-5 py-4">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ClipboardList className="size-5" aria-hidden="true" /> Ficha del paciente (historia clínica)
          </h2>
          <button type="button" onClick={onClose} aria-label="Cerrar ficha" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-5" />
          </button>
        </div>
        <div className="space-y-5 overflow-y-auto px-5 py-4 text-sm">
          {SECTIONS.map((s) => {
            const rows = s.fields.filter((f) => v[f.id]);
            if (!rows.length) return null;
            return (
              <section key={s.id}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{s.title}</h3>
                <dl className="mt-1.5 space-y-1.5">
                  {rows.map((f) => (
                    <div key={f.id} className="flex flex-wrap gap-x-2">
                      <dt className="text-neutral-500">{f.label}:</dt>
                      <dd className="flex items-center gap-2 font-medium">
                        {f.kind === "phone" ? v[f.id].replace("+549", "+54 9 ") : f.unit ? `${v[f.id]} ${f.unit}` : v[f.id]}
                        {f.kind === "phone" && <WhatsappButton phone={v[f.id]} label="Escribir por WhatsApp" />}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            );
          })}
          <p className="text-xs text-neutral-500">Declaración jurada del paciente, completada el {new Date(intake.at).toLocaleDateString("es-AR")}. Secreto profesional.</p>
        </div>
        <div className="border-t border-neutral-200 px-5 py-3 text-right">
          <button type="button" onClick={onClose} className="rounded-full bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700">
            Cerrar
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export function IntakeView({ intake }: { intake: Intake }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-full border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:border-neutral-500 hover:bg-neutral-50"
      >
        <ClipboardList className="size-4" aria-hidden="true" /> Ver ficha del paciente
      </button>
      {typeof document !== "undefined" && createPortal(<AnimatePresence>{open && <IntakeSheet intake={intake} onClose={() => setOpen(false)} />}</AnimatePresence>, document.body)}
    </>
  );
}
