"use client";

import { useState } from "react";
import Link from "next/link";
import { isValidLinkCode, LINK_CODE_MAX, normalizeLinkCode } from "@/lib/reprocann/link-code";

const btn =
  "group inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-bold max-md:min-h-[51px] max-md:rounded-full max-md:text-base transition-all duration-300 ease-out hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/30 active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

export function CodeStep({ onBack, onOk, backLabel = "Volver a la guía", busy = false, error }: { onBack: () => void; onOk: (code: string) => void; backLabel?: string; busy?: boolean; error?: string | null }) {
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
        {error && (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onBack} className="text-sm font-semibold text-pub-on-night underline">
            {backLabel}
          </button>
          <button type="submit" disabled={!valid || busy} className={`${btn} bg-pub-lime text-pub-night hover:brightness-110 disabled:opacity-40`}>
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
