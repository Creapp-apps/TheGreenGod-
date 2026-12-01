"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown, PartyPopper } from "lucide-react";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const ease = [0.22, 1, 0.36, 1] as const;

// Problemas frecuentes: acordeón de a un ítem, con entrada en cascada al hacer scroll y
// despliegue suave (altura + fundido; el texto aparece un instante después).
export function ProblemsAccordion({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const reduced = useReducedMotion();

  return (
    <div className="space-y-3">
      {items.map((p, i) => {
        const isOpen = open === i;
        return (
          <motion.div
            key={p.q}
            initial={reduced ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.45, ease, delay: reduced ? 0 : i * 0.09 }}
            className={
              "overflow-hidden rounded-xl border bg-pub-night-2 transition-colors duration-300 " +
              (isOpen ? "border-pub-lime/60" : "border-pub-line-dark hover:border-pub-line-dark/80")
            }
          >
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              aria-expanded={isOpen}
              aria-controls={`prob-${i}`}
              className={`flex w-full items-center justify-between gap-4 p-4 text-left font-medium text-pub-on-night ${focus}`}
            >
              {p.q}
              <ChevronDown
                aria-hidden="true"
                className={"size-5 shrink-0 text-pub-lime transition-transform duration-300 " + (isOpen ? "rotate-180" : "")}
              />
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  id={`prob-${i}`}
                  key="panel"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.36, ease: [0.4, 0, 0.2, 1] }}
                >
                  <motion.p
                    initial={reduced ? false : { y: -6, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.3, delay: reduced ? 0 : 0.08, ease }}
                    className="px-4 pb-4 text-sm leading-relaxed text-pub-on-night-dim"
                  >
                    {p.a}
                  </motion.p>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        );
      })}
    </div>
  );
}

// Checklist final interactivo: se tilda con clic o teclado, muestra el avance y lo recuerda
// en este navegador (localStorage, opcional: si no está disponible igual funciona).
export function InteractiveChecklist({ id, items }: { id: string; items: string[] }) {
  const key = `tgg_checklist_${id}`;
  const [done, setDone] = useState<number[]>([]);
  const reduced = useReducedMotion();

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restaura lo guardado tras hidratar
      if (raw) setDone((JSON.parse(raw) as number[]).filter((n) => n >= 0 && n < items.length));
    } catch {
      /* sin almacenamiento: queda en memoria */
    }
  }, [key, items.length]);

  function toggle(i: number) {
    setDone((cur) => {
      const next = cur.includes(i) ? cur.filter((n) => n !== i) : [...cur, i];
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* ignorado */
      }
      return next;
    });
  }

  const count = done.length;
  const all = count === items.length;

  return (
    <div>
      <div className="mt-5 flex items-center gap-3" aria-live="polite">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-pub-night-2">
          <motion.div
            className="h-full rounded-full bg-pub-lime"
            animate={{ width: `${(count / items.length) * 100}%` }}
            transition={reduced ? { duration: 0 } : { duration: 0.4, ease }}
          />
        </div>
        <span className="shrink-0 text-sm tabular-nums text-pub-on-night-dim">
          {count} de {items.length}
        </span>
      </div>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {items.map((c, i) => {
          const on = done.includes(i);
          return (
            <li key={c}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(i)}
                className={
                  "flex w-full items-start gap-3 rounded-xl border p-4 text-left text-sm transition-colors duration-200 " +
                  focus +
                  " " +
                  (on
                    ? "border-pub-lime/60 bg-pub-lime/10 text-pub-on-night"
                    : "border-pub-line-dark bg-pub-night-2 text-pub-on-night hover:border-pub-lime/50")
                }
              >
                <span
                  aria-hidden="true"
                  className={
                    "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors duration-200 " +
                    (on ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-lime")
                  }
                >
                  <AnimatePresence initial={false}>
                    {on && (
                      <motion.span
                        key="tick"
                        initial={reduced ? false : { scale: 0, rotate: -30 }}
                        animate={{ scale: 1, rotate: 0 }}
                        exit={{ scale: 0 }}
                        transition={{ type: "spring", stiffness: 500, damping: 22 }}
                        className="flex"
                      >
                        <Check className="size-3.5" strokeWidth={3} />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
                <span className={on ? "text-pub-on-night-dim line-through decoration-pub-lime/60" : ""}>{c}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <AnimatePresence>
        {all && (
          <motion.p
            initial={reduced ? false : { opacity: 0, y: 8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.35, ease }}
            className="mt-4 flex items-center justify-center gap-2 overflow-hidden text-center font-semibold text-pub-lime"
          >
            <PartyPopper className="size-5" aria-hidden="true" /> ¡Listo! Ya podés avanzar con tu consulta médica.
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
