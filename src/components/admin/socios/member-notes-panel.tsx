"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Plus, Trash2 } from "lucide-react";
import { addMemberNote, deleteMemberNote } from "@/app/admin/socios/extras-actions";
import { NOTE_MAX_CHARS, type MemberNote } from "@/lib/socios/member-extras";

const fmtDT = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });
const ERRORS: Record<string, string> = {
  sin_permiso: "No tenés permiso para agregar notas.",
  nota_invalida: `Escribí una nota de hasta ${NOTE_MAX_CHARS} caracteres.`,
  limite: "Llegaste al máximo de notas de esta ficha.",
  conflicto: "La ficha cambió mientras guardabas. Probá de nuevo.",
};

/** Notas de la ficha: se agregan una por una, con autor y fecha, y la más nueva arriba. */
export function MemberNotesPanel({ memberId, notes, legacyNote, canWrite }: { memberId: string; notes: MemberNote[]; legacyNote: string | null; canWrite: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setError(null);
    start(async () => {
      const res = await addMemberNote(memberId, text);
      if (!res.ok) return setError(ERRORS[res.error ?? ""] ?? "No se pudo guardar la nota.");
      setText("");
      router.refresh();
    });
  }

  function remove(id: string) {
    setError(null);
    start(async () => {
      const res = await deleteMemberNote(memberId, id);
      setConfirmId(null);
      if (!res.ok) return setError(ERRORS[res.error ?? ""] ?? "No se pudo eliminar la nota.");
      router.refresh();
    });
  }

  return (
    <MotionConfig reducedMotion="user">
      <section aria-label="Notas" className="space-y-4">
        <h2 className="text-base font-semibold">Notas</h2>

        {canWrite ? (
          <form onSubmit={add} className="space-y-2">
            <label className="block">
              <span className="sr-only">Nueva nota</span>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                maxLength={NOTE_MAX_CHARS}
                placeholder="Escribí una nota sobre este paciente…"
                className="w-full resize-y rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-neutral-400 focus:ring-2 focus:ring-neutral-200"
              />
            </label>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs tabular-nums text-neutral-400">{text.length}/{NOTE_MAX_CHARS}</span>
              <button type="submit" disabled={pending || !text.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50">
                <Plus className="size-4" aria-hidden /> Agregar nota
              </button>
            </div>
          </form>
        ) : null}

        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}

        {notes.length === 0 && !legacyNote ? <p className="text-sm italic text-neutral-500">Sin notas.</p> : null}

        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {notes.map((n) => (
              <motion.li
                key={n.id}
                layout
                initial={{ opacity: 0, height: 0, y: -8 }}
                animate={{ opacity: 1, height: "auto", y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="rounded-xl border border-neutral-200/70 bg-neutral-50 px-4 py-3">
                  <p className="whitespace-pre-wrap break-words text-sm">{n.text}</p>
                  <div className="mt-2 flex items-center justify-between gap-3 text-xs text-neutral-500">
                    <span>{n.by_name ?? "Usuario"} · {fmtDT.format(new Date(n.at))}</span>
                    {canWrite ? (
                      confirmId === n.id ? (
                        <span className="flex items-center gap-1">
                          <button type="button" onClick={() => remove(n.id)} disabled={pending} className="rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50">Eliminar</button>
                          <button type="button" onClick={() => setConfirmId(null)} className="rounded-md border border-neutral-300 px-2.5 py-1 hover:bg-white">Cancelar</button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setConfirmId(n.id)} aria-label="Eliminar nota" className="rounded-md p-1.5 hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="size-4" />
                        </button>
                      )
                    ) : null}
                  </div>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
          {legacyNote ? (
            <li className="rounded-xl border border-dashed border-neutral-200 px-4 py-3">
              <p className="whitespace-pre-wrap break-words text-sm">{legacyNote}</p>
              <p className="mt-2 text-xs text-neutral-500">Nota de la ficha (se edita en la pestaña Editar)</p>
            </li>
          ) : null}
        </ul>
      </section>
    </MotionConfig>
  );
}
