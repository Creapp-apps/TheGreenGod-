"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, ExternalLink } from "lucide-react";
import type { Step } from "@/lib/publico/guias";
import { GuideMock } from "@/components/publico/guias/guide-mock";
import { CalloutBox } from "@/components/publico/guias/callout-box";

const btn =
  "group inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-bold max-md:min-h-[51px] max-md:rounded-full max-md:text-base transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

export function LinkCodeWizard({
  steps,
  step,
  done,
  onStep,
  onComplete,
}: {
  steps: Step[];
  step: number;
  done: number[];
  onStep: (n: number) => void;
  /** "Hecho, seguir": marca el paso como hecho y avanza (o termina, si es el último). */
  onComplete: (n: number) => void;
}) {
  const reduce = useReducedMotion();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // Dirección de la transición (1 = adelante): se fija al navegar, no al renderizar.
  const [dir, setDir] = useState<1 | -1>(1);
  const goTo = (n: number) => {
    setDir(n >= step ? 1 : -1);
    onStep(n);
  };
  const shift = reduce ? 0 : 28;
  const s = steps[step];
  const last = step === steps.length - 1;
  return (
    <section aria-labelledby="wiz-title" className="space-y-6">
      <div>
        <p className="text-sm font-semibold text-pub-lime">
          Paso {step + 1} de {steps.length}
        </p>
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={step + 1}
          aria-label="Progreso"
          className="mt-2 h-2 overflow-hidden rounded-full bg-pub-on-night/10"
        >
          <div
            className="h-full rounded-full bg-pub-lime transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${((step + 1) / steps.length) * 100}%` }}
          />
        </div>
        <ol className="mt-3 flex flex-wrap gap-2" aria-label="Pasos">
          {steps.map((st, i) => {
            const isDone = done.includes(i);
            // Solo se puede volver a un paso ya hecho o ir al actual (no saltear hacia adelante).
            const reachable = isDone || i <= step;
            return (
              <li key={st.title}>
                <button
                  type="button"
                  disabled={!reachable}
                  aria-current={i === step ? "step" : undefined}
                  aria-label={`Paso ${i + 1}: ${st.title}${isDone ? " (hecho)" : ""}`}
                  onClick={() => goTo(i)}
                  className={
                    "flex size-8 items-center justify-center rounded-full text-xs font-bold transition " +
                    (i === step
                      ? "bg-pub-lime text-pub-night"
                      : isDone
                        ? "bg-pub-lime/30 text-pub-on-night"
                        : "bg-pub-on-night/10 text-pub-on-night-dim") +
                    " disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
                  }
                >
                  {isDone && i !== step ? <Check className="size-4" aria-hidden="true" /> : i + 1}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div
          key={step}
          custom={dir}
          className="space-y-4"
          initial={{ opacity: 0, x: dir * shift }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -dir * shift }}
          transition={{ duration: reduce ? 0.12 : 0.28, ease: [0.22, 1, 0.36, 1] }}
          onAnimationComplete={() => {
            // Al cambiar de paso el foco va al título, para que lectores de pantalla lo anuncien.
            if (first.current) first.current = false;
            else titleRef.current?.focus({ preventScroll: true });
          }}
        >
        <h2 id="wiz-title" ref={titleRef} tabIndex={-1} className="font-pub-serif text-2xl font-semibold leading-snug text-pub-on-night">
          {s.title}
        </h2>
        <div className="space-y-3 leading-relaxed text-pub-on-night-dim">
          {s.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
        {s.mock && <GuideMock id={s.mock} />}
        {s.callout && <CalloutBox c={s.callout} />}
        {s.link && (
          <a
            href={s.link.href}
            {...(s.link.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
            className={`${btn} bg-pub-lime text-pub-night hover:brightness-110`}
          >
            {s.link.label} <ExternalLink className="size-4" aria-hidden="true" />
          </a>
        )}
        </motion.div>
      </AnimatePresence>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => goTo(step - 1)}
          className={`${btn} border-2 border-pub-on-night/30 text-pub-on-night hover:bg-pub-on-night/10 disabled:opacity-40`}
        >
          <ArrowLeft className="size-4 transition-transform duration-300 group-hover:-translate-x-1 motion-reduce:transform-none" aria-hidden="true" /> Atrás
        </button>
        <button
          type="button"
          onClick={() => {
            setDir(1);
            onComplete(step);
          }}
          className={`${btn} bg-pub-lime text-pub-night hover:brightness-110`}
        >
          {last ? "Ya tengo mi código" : "Hecho, seguir"} <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
