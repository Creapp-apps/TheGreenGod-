"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getGuide } from "@/lib/publico/guias";
import { isValidLinkCode, LINK_CODE_MAX, normalizeLinkCode } from "@/lib/reprocann/link-code";
import { BookingFlow, type BookingDoctor } from "@/components/publico/booking-flow";
import { LinkCodeWizard } from "./link-code-wizard";
import { parseWizard, serializeWizard, WIZARD_STORAGE_KEY, type WizardState } from "./wizard-state";

const STEPS = getGuide("reprocann")?.steps ?? [];
const btn =
  "inline-flex min-h-11 items-center justify-center rounded-lg px-5 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

function readStored(): WizardState {
  try {
    return parseWizard(window.localStorage.getItem(WIZARD_STORAGE_KEY), STEPS.length);
  } catch {
    return { phase: "pregunta" };
  }
}

export function LinkCodeGate({ doctors, tz }: { doctors: BookingDoctor[]; tz?: string }) {
  const [state, setState] = useState<WizardState | null>(null);

  // Se lee tras montar para no desincronizar la hidratación; si falla, arranca en la pregunta.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura única de localStorage tras montar
    setState(readStored());
  }, []);

  function go(next: WizardState) {
    setState(next);
    try {
      window.localStorage.setItem(WIZARD_STORAGE_KEY, serializeWizard(next));
    } catch {
      /* sin storage: la página sigue funcionando */
    }
  }

  if (!state) return <div className="min-h-64" aria-busy="true" />;

  if (state.phase === "reservar") {
    return (
      <div className="space-y-4">
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-pub-line-dark bg-white/5 px-4 py-3 text-sm text-pub-on-night">
          <span>
            Tu código: <strong className="tracking-wide">{state.code}</strong>
          </span>
          <button type="button" onClick={() => go({ phase: "codigo" })} className="font-semibold underline">
            Cambiar mi código
          </button>
        </p>
        <BookingFlow doctors={doctors} tz={tz} initialCode={state.code} />
      </div>
    );
  }

  if (state.phase === "pasos") {
    return (
      <LinkCodeWizard
        steps={STEPS}
        step={state.step}
        done={state.done}
        onStep={(n) => go({ phase: "pasos", step: n, done: state.done })}
        onDone={(n) => go({ phase: "pasos", step: state.step, done: [...new Set([...state.done, n])] })}
        onFinish={() => go({ phase: "codigo" })}
      />
    );
  }

  if (state.phase === "codigo") return <CodeStep onBack={() => go({ phase: "pasos", step: 0, done: [] })} onOk={(code) => go({ phase: "reservar", code })} />;

  return (
    <section aria-labelledby="gate-q" className="space-y-5 text-center">
      <h2 id="gate-q" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
        ¿Ya tenés tu código de vinculación?
      </h2>
      <p className="mx-auto max-w-xl leading-relaxed text-pub-on-night-dim">
        Es el código que te da el REPROCANN al registrarte como paciente. Lo necesitamos para tu consulta médica. Si
        todavía no lo tenés, te guiamos paso a paso.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={() => go({ phase: "codigo" })} className={`${btn} bg-pub-lime text-pub-night hover:brightness-110`}>
          Sí, ya lo tengo
        </button>
        <button
          type="button"
          onClick={() => go({ phase: "pasos", step: 0, done: [] })}
          className={`${btn} border-2 border-white/40 text-pub-on-night hover:bg-white/10`}
        >
          No, guiame
        </button>
      </div>
    </section>
  );
}

function CodeStep({ onBack, onOk }: { onBack: () => void; onOk: (code: string) => void }) {
  const [value, setValue] = useState("");
  const valid = isValidLinkCode(value);
  const showError = value.length > 0 && !valid;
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
          onChange={(e) => setValue(normalizeLinkCode(e.target.value))}
          maxLength={LINK_CODE_MAX}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={showError || undefined}
          aria-describedby="gate-code-msg"
          className="min-h-11 w-full rounded-lg border-2 border-white/30 bg-white/5 px-4 text-lg tracking-widest text-pub-on-night outline-none focus:border-pub-lime"
        />
        <p id="gate-code-msg" className={"text-sm " + (showError ? "text-red-300" : "text-pub-on-night-dim")} aria-live="polite">
          {showError ? "Revisá tu código de vinculación: debe tener entre 6 y 20 letras, números o guiones." : valid ? "Código válido." : " "}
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
