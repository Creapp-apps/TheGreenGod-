"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getGuide } from "@/lib/publico/guias";
import { isValidLinkCode, LINK_CODE_MAX, normalizeLinkCode } from "@/lib/reprocann/link-code";
import { BookingFlow, type BookingDoctor } from "@/components/publico/booking-flow";
import { LinkCodeWizard } from "./link-code-wizard";
import { completeStep, parseWizard, serializeWizard, WIZARD_STORAGE_KEY, type WizardState } from "./wizard-state";

const STEPS = getGuide("reprocann")?.steps ?? [];
const btn =
  "group inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-bold max-md:min-h-[51px] max-md:rounded-full max-md:text-base transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

function readStored(): WizardState {
  try {
    return parseWizard(window.sessionStorage.getItem(WIZARD_STORAGE_KEY), STEPS.length);
  } catch {
    return { phase: "pregunta" };
  }
}

export function LinkCodeGate({
  doctors,
  tz,
  compact,
  onDone,
}: {
  doctors: BookingDoctor[];
  tz?: string;
  compact?: boolean;
  onDone?: () => void;
}) {
  const [state, setState] = useState<WizardState | null>(null);

  // Se lee tras montar para no desincronizar la hidratación; si falla, arranca en la pregunta.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura única de localStorage tras montar
    setState(readStored());
  }, []);

  function go(next: WizardState) {
    setState(next);
    try {
      window.sessionStorage.setItem(WIZARD_STORAGE_KEY, serializeWizard(next));
    } catch {
      /* sin storage: la página sigue funcionando */
    }
  }

  const reduce = useReducedMotion();
  if (!state) return <GateSkeleton />;

  let view: React.ReactNode;
  if (state.phase === "reservar") {
    view = <BookingFlow doctors={doctors} tz={tz} compact={compact} onDone={onDone} initialCode={state.code} />;
  } else if (state.phase === "pasos") {
    view = (
      <LinkCodeWizard
        steps={STEPS}
        step={state.step}
        done={state.done}
        onStep={(n) => go({ phase: "pasos", step: n, done: state.done })}
        onComplete={(n) => go(completeStep(state, n, STEPS.length))}
      />
    );
  } else if (state.phase === "codigo") {
    view = <CodeStep onBack={() => go({ phase: "pasos", step: 0, done: [] })} onOk={(code) => go({ phase: "reservar", code })} />;
  } else {
    view = (
      <section aria-labelledby="gate-q" className="space-y-5 text-center">
        <h2 id="gate-q" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          ¿Ya tenés tu código de vinculación?
        </h2>
        <p className="mx-auto max-w-xl leading-relaxed text-pub-on-night-dim">
          Es el código que te da el REPROCANN al registrarte como paciente. Lo necesitamos para tu consulta médica. Si
          todavía no lo tenés, te guiamos paso a paso.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => go({ phase: "codigo" })}
            className={`${btn} bg-pub-lime text-pub-night hover:brightness-110`}
          >
            Sí, ya lo tengo
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => go({ phase: "pasos", step: 0, done: [] })}
            className={`${btn} border-2 border-pub-on-night/40 text-pub-on-night hover:border-pub-lime hover:bg-pub-lime/15 hover:text-pub-lime`}
          >
            No, guiame
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  const shift = reduce ? 0 : 16;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={state.phase}
        initial={{ opacity: 0, y: shift }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -shift }}
        transition={{ duration: reduce ? 0.12 : 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        {view}
      </motion.div>
    </AnimatePresence>
  );
}

/** Esqueleto mientras se lee el estado guardado: evita que el contenido aparezca de golpe. */
function GateSkeleton() {
  return (
    <div className="space-y-5 text-center" aria-busy="true" aria-label="Cargando">
      <div className="mx-auto h-8 w-3/4 animate-pulse rounded-lg bg-pub-on-night/10" />
      <div className="mx-auto h-4 w-full max-w-xl animate-pulse rounded bg-pub-on-night/10" />
      <div className="mx-auto h-4 w-2/3 animate-pulse rounded bg-pub-on-night/10" />
      <div className="flex justify-center gap-3">
        <div className="h-11 w-40 animate-pulse rounded-lg bg-pub-on-night/10" />
        <div className="h-11 w-36 animate-pulse rounded-lg bg-pub-on-night/10" />
      </div>
    </div>
  );
}

function CodeStep({ onBack, onOk }: { onBack: () => void; onOk: (code: string) => void }) {
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const valid = isValidLinkCode(value);
  const showError = value.length > 0 && !valid && (touched || value.length >= 13);
  return (
    <section aria-labelledby="code-title" className="space-y-5">
      <h2 id="code-title" className="font-pub-serif text-2xl font-semibold text-pub-on-night">
        Ingresá tu código de vinculación
      </h2>
      <p className="leading-relaxed text-pub-on-night-dim">
        Lo ves en “Identificación”, dentro de tu registro en el REPROCANN. Escribilo tal cual aparece.
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onOk(value);
        }}
      >
        <label htmlFor="gate-code" className="block text-sm font-medium text-pub-on-night">
          Código de vinculación
        </label>
        <input
          id="gate-code"
          value={value}
          onChange={(e) => setValue(normalizeLinkCode(e.target.value).slice(0, LINK_CODE_MAX))}
          onBlur={() => setTouched(true)}
          maxLength={LINK_CODE_MAX + 7} // deja pegar con espacios o guiones; se normaliza y recorta
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={showError || undefined}
          aria-describedby="gate-code-msg"
          className="min-h-11 w-full rounded-lg border-2 border-pub-on-night/30 bg-pub-on-night/5 px-4 text-lg tracking-widest text-pub-on-night outline-none focus:border-pub-lime"
        />
        <p id="gate-code-msg" className={"text-sm " + (showError ? "text-red-300" : "text-pub-on-night-dim")} aria-live={showError ? "polite" : "off"}>
          {showError ? "Revisá tu código de vinculación: debe tener 13 letras y números." : valid ? "Código válido." : " "}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onBack} className="text-sm font-semibold text-pub-on-night underline">
            Volver a la guía
          </button>
          <button type="submit" disabled={!valid} className={`${btn} bg-pub-lime text-pub-night hover:brightness-110 disabled:opacity-40`}>
            Continuar
          </button>
        </div>
      </form>
      <p className="text-sm text-pub-on-night-dim">
        ¿No sabés dónde está?{" "}
        <Link href="/guias/reprocann" className="underline" target="_blank">
          Mirá la guía completa
        </Link>
        .
      </p>
    </section>
  );
}
