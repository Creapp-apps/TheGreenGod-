"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, CheckboxOption, TextInput } from "@/components/mobile";
import { checkName } from "@/lib/portal/names";
import { isValidLinkCode, LINK_CODE_LENGTH, normalizeLinkCode } from "@/lib/reprocann/link-code";

type Props = {
  capacity: number;
  remaining: number;
  busy: boolean;
  /** Pausa o bloqueo del administrador: en vez del formulario, un aviso. */
  blocked?: "paused" | "locked" | null;
  /** Error devuelto por el servidor tras el envío. */
  serverError?: string | null;
  onSubmit: (first: string, last: string, linkCode: string, meta: { human: boolean; trap: string; elapsedMs: number }) => void;
};

const field =
  "peer w-full border-0 border-b border-pub-line-dark bg-transparent px-0 pb-2 pt-6 text-lg text-pub-on-night outline-none transition-colors placeholder-transparent focus:border-pub-lime";
const floating =
  "pointer-events-none absolute left-0 top-5 origin-left text-base text-pub-on-night-dim transition-all duration-200 peer-focus:top-0 peer-focus:scale-75 peer-focus:text-pub-lime peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:scale-75";

const MQ = "(max-width: 639px)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(MQ);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** true en celulares (<640 px). En el servidor es false: la apertura con logo tapa el cambio al hidratar. */
function useIsMobile() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(MQ).matches, () => false);
}

export function PortalForm({ capacity, remaining, busy, blocked = null, serverError = null, onSubmit }: Props) {
  const mobile = useIsMobile();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [code, setCode] = useState("");
  const [human, setHuman] = useState(false);
  const [errors, setErrors] = useState<{ first?: string; last?: string; code?: string; human?: string }>({});
  const [trap, setTrap] = useState("");
  const startedAt = useRef(0);
  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  if (blocked) {
    return (
      <div role="status" className="w-full max-w-md rounded-2xl border border-pub-line-dark bg-pub-night-2/60 p-8 text-center backdrop-blur-md">
        <p className="font-[family-name:var(--font-oswald)] text-3xl uppercase tracking-wide text-pub-lime">{blocked === "locked" ? "Acceso cerrado" : "Ingresos en pausa"}</p>
        <p className="mt-3 text-pub-on-night-dim">
          {blocked === "locked" ? "El sitio está cerrado temporalmente. Volvé a intentar más tarde." : "Por ahora no se abren nuevos ingresos. Quienes ya ingresaron pueden seguir entrando."}
        </p>
      </div>
    );
  }

  if (remaining <= 0) {
    return (
      <div role="status" className="w-full max-w-md rounded-2xl border border-pub-line-dark bg-pub-night-2/60 p-8 text-center backdrop-blur-md">
        <p className="font-[family-name:var(--font-oswald)] text-3xl uppercase tracking-wide text-pub-lime">Cupo completo</p>
        <p className="mt-3 text-pub-on-night-dim">
          Los {capacity} ingresos de esta tanda ya se gastaron. Cuando abramos nuevos cupos, vas a poder entrar.
        </p>
      </div>
    );
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const r = checkName(first, last);
    const next: typeof errors = {};
    if (!r.ok) next[r.field] = r.message;
    if (!isValidLinkCode(code)) next.code = `Tu código de vinculación tiene ${LINK_CODE_LENGTH} letras y números.`;
    if (!human) next.human = "Confirmá que sos una persona.";
    setErrors(next);
    if (!r.ok || !human || next.code) return;
    onSubmit(r.first, r.last, code, { human, trap, elapsedMs: Date.now() - startedAt.current });
  }

  if (mobile) {
    // Vista mobile de la plataforma: componentes del kit (inputs de 50 px, botón píldora de 51 px, margen de 16 px).
    const dark = "border-white/15 bg-white/10 text-pub-on-night placeholder:text-pub-on-night-dim";
    return (
      <form
        onSubmit={submit}
        noValidate
        aria-busy={busy}
        className="w-full space-y-3 rounded-3xl border border-pub-line-dark bg-pub-night-2/70 p-4 backdrop-blur-md"
      >
        <div>
          <TextInput id="pt-first" aria-label="Nombre" placeholder="Nombre" autoComplete="given-name" enterKeyHint="next" value={first} disabled={busy}
            className={dark} onChange={(e) => setFirst(e.target.value)} aria-invalid={errors.first ? true : undefined}
            aria-describedby={errors.first ? "pt-first-err" : undefined} />
          {errors.first && <p id="pt-first-err" className="mt-1 px-1 text-sm text-pub-lime">{errors.first}</p>}
        </div>
        <div>
          <TextInput id="pt-last" aria-label="Apellido" placeholder="Apellido" autoComplete="family-name" enterKeyHint="go" value={last} disabled={busy}
            className={dark} onChange={(e) => setLast(e.target.value)} aria-invalid={errors.last ? true : undefined}
            aria-describedby={errors.last ? "pt-last-err" : undefined} />
          {errors.last && <p id="pt-last-err" className="mt-1 px-1 text-sm text-pub-lime">{errors.last}</p>}
        </div>
        <div>
          <TextInput id="pt-code" aria-label="Código de vinculación" placeholder="Código de vinculación" autoComplete="off" autoCapitalize="characters" enterKeyHint="go" value={code} disabled={busy}
            className={dark} onChange={(e) => setCode(normalizeLinkCode(e.target.value).slice(0, LINK_CODE_LENGTH))} aria-invalid={errors.code ? true : undefined}
            aria-describedby={errors.code ? "pt-code-err" : undefined} />
          {errors.code && <p id="pt-code-err" className="mt-1 px-1 text-sm text-pub-lime">{errors.code}</p>}
        </div>
        <div className="flex flex-col items-center py-1">
          <CheckboxOption label="Soy humano" checked={human} disabled={busy} onChange={(e) => setHuman(e.target.checked)}
            className="items-center text-base text-pub-on-night" aria-describedby={errors.human ? "pt-human-err" : undefined} />
          {errors.human && <p id="pt-human-err" className="mt-1 text-center text-sm text-pub-lime">{errors.human}</p>}
        </div>
        <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            No completar este campo
            <input type="text" name="sitio-web" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
          </label>
        </div>
        {serverError && (
          <p role="alert" className="text-center text-sm text-pub-lime">
            {serverError}
          </p>
        )}
        <Button type="submit" disabled={busy} className="shadow-[0_0_28px_rgba(184,242,74,0.25)]">
          {busy ? "Abriendo la puerta…" : "Entrar"}
        </Button>
      </form>
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-busy={busy}
      className="w-full max-w-md space-y-6 rounded-2xl border border-pub-line-dark bg-pub-night-2/60 p-6 backdrop-blur-md sm:p-8"
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="relative">
          <input id="pt-first" className={field} placeholder=" " autoComplete="given-name" value={first} disabled={busy}
            onChange={(e) => setFirst(e.target.value)} aria-invalid={errors.first ? true : undefined}
            aria-describedby={errors.first ? "pt-first-err" : undefined} />
          <label htmlFor="pt-first" className={floating}>Nombre</label>
          {errors.first && <p id="pt-first-err" className="mt-1 text-sm text-pub-lime">{errors.first}</p>}
        </div>
        <div className="relative">
          <input id="pt-last" className={field} placeholder=" " autoComplete="family-name" value={last} disabled={busy}
            onChange={(e) => setLast(e.target.value)} aria-invalid={errors.last ? true : undefined}
            aria-describedby={errors.last ? "pt-last-err" : undefined} />
          <label htmlFor="pt-last" className={floating}>Apellido</label>
          {errors.last && <p id="pt-last-err" className="mt-1 text-sm text-pub-lime">{errors.last}</p>}
        </div>
      </div>

      <div className="relative">
        <input id="pt-code" className={field} placeholder=" " autoComplete="off" autoCapitalize="characters" value={code} disabled={busy}
          onChange={(e) => setCode(normalizeLinkCode(e.target.value).slice(0, LINK_CODE_LENGTH))} aria-invalid={errors.code ? true : undefined}
          aria-describedby={errors.code ? "pt-code-err" : undefined} />
        <label htmlFor="pt-code" className={floating}>Código de vinculación</label>
        {errors.code && <p id="pt-code-err" className="mt-1 text-sm text-pub-lime">{errors.code}</p>}
      </div>

      <div className="flex flex-col items-center">
        <label className="group flex cursor-pointer items-center gap-3 select-none">
          <input type="checkbox" className="peer sr-only" checked={human} disabled={busy}
            onChange={(e) => setHuman(e.target.checked)} aria-describedby={errors.human ? "pt-human-err" : undefined} />
          <span className="grid size-6 place-items-center rounded-md border border-pub-line-dark transition-all duration-200 group-hover:border-pub-lime peer-checked:border-pub-lime peer-checked:bg-pub-lime peer-focus-visible:ring-2 peer-focus-visible:ring-pub-lime peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-pub-night">
            <svg viewBox="0 0 24 24" className="size-4 text-pub-night" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
              style={{ strokeDasharray: 24, strokeDashoffset: human ? 0 : 24, transition: "stroke-dashoffset .25s ease" }}>
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <span className="text-pub-on-night">Soy humano</span>
        </label>
        {errors.human && <p id="pt-human-err" className="mt-2 text-center text-sm text-pub-lime">{errors.human}</p>}
      </div>

        <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            No completar este campo
            <input type="text" name="sitio-web" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
          </label>
        </div>
        {serverError && (
          <p role="alert" className="text-center text-sm text-pub-lime">
            {serverError}
          </p>
        )}
      <button
        type="submit"
        disabled={busy}
        className="cta-anim relative w-full overflow-hidden rounded-full bg-pub-lime px-6 py-4 font-semibold text-pub-night transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60"
        style={{ animation: "cta-glow 2.6s ease-in-out infinite" }}
      >
        <span aria-hidden className="cta-anim pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/40 blur-md" style={{ animation: "cta-shine 3.2s ease-in-out infinite" }} />
        <span className="relative">{busy ? "Abriendo la puerta…" : "Entrar"}</span>
      </button>
    </form>
  );
}
