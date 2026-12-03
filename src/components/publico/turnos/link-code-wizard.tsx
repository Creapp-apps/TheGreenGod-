"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, Check, ExternalLink } from "lucide-react";
import type { Step } from "@/lib/publico/guias";
import { GuideMock } from "@/components/publico/guias/guide-mock";
import { CalloutBox } from "@/components/publico/guias/callout-box";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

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
  const titleRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // Al cambiar de paso el foco va al título, para que lectores de pantalla lo anuncien.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    titleRef.current?.focus();
  }, [step]);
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
          className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"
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
                  onClick={() => onStep(i)}
                  className={
                    "flex size-8 items-center justify-center rounded-full text-xs font-bold transition " +
                    (i === step
                      ? "bg-pub-lime text-pub-night"
                      : isDone
                        ? "bg-pub-lime/30 text-pub-on-night"
                        : "bg-white/10 text-pub-on-night-dim") +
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

      <div key={step} className="space-y-4">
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
            className={`${btn} border-2 border-white/40 bg-white/10 text-pub-on-night hover:bg-white hover:text-pub-night`}
          >
            {s.link.label} <ExternalLink className="size-4" aria-hidden="true" />
          </a>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => onStep(step - 1)}
          className={`${btn} border-2 border-white/30 text-pub-on-night hover:bg-white/10 disabled:opacity-40`}
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> Atrás
        </button>
        <button
          type="button"
          onClick={() => onComplete(step)}
          className={`${btn} bg-pub-lime text-pub-night hover:brightness-110`}
        >
          {last ? "Ya tengo mi código" : "Hecho, seguir"} <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
