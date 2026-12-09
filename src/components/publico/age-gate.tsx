"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useBrandIdentity } from "@/components/brand/brand-identity";
import { AGE_KEY } from "./age-gate-boot";

const EXIT_MS = 600;

/**
 * Barrera de mayoría de edad (+18): modal central bloqueante sobre todo el sitio. El HTML del servidor ya trae la capa y
 * un script previo al primer pintado la activa (<html data-age="1">), así no se ve ningún cuadro de la web antes de
 * confirmar. Entra con un deslizamiento suave desde abajo; no se cierra con Escape ni con un clic afuera.
 */
export function AgeGate() {
  const brand = useBrandIdentity();
  const [denied, setDenied] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  // Foco dentro del modal y Tab atrapado mientras está abierto.
  useEffect(() => {
    const root = document.documentElement;
    if (root.getAttribute("data-age") !== "1") return;
    const focusables = () => Array.from(card.current?.querySelectorAll<HTMLElement>("button") ?? []);
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (root.getAttribute("data-age") !== "1") return;
      if (e.key === "Escape") return e.preventDefault();
      if (e.key !== "Tab") return;
      const f = focusables();
      if (f.length === 0) return;
      const first = f[0];
      const last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!card.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [denied]);

  function accept() {
    const root = document.documentElement;
    try {
      localStorage.setItem(AGE_KEY, String(Date.now()));
    } catch {
      /* sin almacenamiento: se vuelve a preguntar en la próxima visita */
    }
    root.setAttribute("data-age", "out");
    setTimeout(() => root.removeAttribute("data-age"), EXIT_MS);
  }

  const logo = brand.wordmarkUrl ?? brand.markUrl;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="tgg-age-title" aria-describedby="tgg-age-desc" className="tgg-age fixed inset-0 z-[110] items-center justify-center overflow-hidden bg-pub-night/95 p-4 backdrop-blur-md">
      {/* Resplandor lima de la marca. */}
      <div aria-hidden="true" className="tgg-age-glow pointer-events-none absolute h-[70vmin] w-[70vmin] rounded-full bg-pub-lime/15 blur-[100px]" />
      <div ref={card} className="tgg-age-card relative w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-pub-night p-8 text-center shadow-2xl shadow-black/50">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-pub-lime to-transparent" />
        <div className="tgg-age-logo mx-auto mb-5 flex h-20 items-center justify-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={brand.name} className="max-h-20 w-auto max-w-[70%] object-contain drop-shadow-[0_0_32px_color-mix(in_srgb,var(--color-pub-lime)_30%,transparent)]" />
          ) : (
            <span className="font-pub-serif text-3xl font-semibold text-pub-on-night">{brand.name}</span>
          )}
        </div>

        <div className="tgg-age-text">
          <span className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full bg-pub-lime/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-pub-lime">
            <ShieldCheck className="size-3.5" aria-hidden="true" /> Solo mayores de 18
          </span>
          <h2 id="tgg-age-title" className="font-pub-serif text-3xl font-semibold text-pub-on-night">
            {denied ? "Todavía no podés pasar" : "¿Sos mayor de 18 años?"}
          </h2>
          <p id="tgg-age-desc" className="mt-3 text-sm leading-relaxed text-pub-on-night-dim">
            {denied
              ? "El acceso a este sitio es solo para personas mayores de edad. Cuando cumplas 18, te esperamos."
              : `${brand.name} brinda información sobre cannabis medicinal. Para continuar, confirmá que tenés 18 años o más.`}
          </p>
        </div>

        <div className="tgg-age-actions mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
          {denied ? (
            <button type="button" onClick={() => setDenied(false)} className="rounded-full border border-white/20 px-6 py-3 text-sm font-semibold text-pub-on-night transition hover:bg-white/10">
              Volver
            </button>
          ) : (
            <>
              <button type="button" onClick={accept} className="rounded-full bg-pub-lime px-6 py-3 text-sm font-semibold text-pub-night shadow-lg shadow-pub-lime/20 transition hover:brightness-110 active:scale-[0.98]">
                Sí, soy mayor de 18
              </button>
              <button type="button" onClick={() => setDenied(true)} className="rounded-full border border-white/20 px-6 py-3 text-sm font-semibold text-pub-on-night transition hover:bg-white/10">
                No, soy menor
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
