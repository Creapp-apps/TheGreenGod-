"use client";

import { useEffect, useState } from "react";
import type { BrandIdentity } from "@/lib/brand/identity";

const HOLD_MS = 2900; // el logo se luce antes de abrir la escena
const LEAVE_MS = 1700; // duración del disolve
const SETTLE_MS = 1900; // la entrada del logo dura ~1,7 s: la escena se monta después, sin competirle

/**
 * Apertura cinematográfica: el logo emerge de la oscuridad con resplandor y un haz de luz, se sostiene y se
 * disuelve hacia adelante mientras la cámara del invernadero empieza a avanzar. Va en el HTML del servidor
 * (fondo opaco desde el primer pintado) para que la escena nunca se vea armándose.
 */
export function PortalIntro({ brand, reducedMotion, ready, onSettled, onReveal }: { brand: BrandIdentity; reducedMotion: boolean; ready: boolean; onSettled: () => void; onReveal: () => void }) {
  const [stage, setStage] = useState<"hidden" | "in" | "leave" | "gone">("hidden");
  const [held, setHeld] = useState(false);
  const [late, setLate] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setStage("in"));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (stage === "hidden" || stage === "gone") return;
    if (stage === "in") {
      // La entrada del logo se reproduce sola; recién después se monta la escena pesada (con el logo quieto).
      const settle = setTimeout(onSettled, reducedMotion ? 0 : SETTLE_MS);
      const hold = setTimeout(() => setHeld(true), reducedMotion ? 700 : HOLD_MS);
      const give = setTimeout(() => setLate(true), 9000); // red de seguridad si la escena nunca avisa
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && setStage("leave");
      document.addEventListener("keydown", onKey);
      return () => {
        clearTimeout(settle);
        clearTimeout(hold);
        clearTimeout(give);
        document.removeEventListener("keydown", onKey);
      };
    }
    onReveal();
    const t = setTimeout(() => setStage("gone"), reducedMotion ? 400 : LEAVE_MS);
    return () => clearTimeout(t);
  }, [stage, reducedMotion, onReveal, onSettled]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- avanza la secuencia cuando se cumplen las condiciones externas (escena lista)
    if (stage === "in" && held && (ready || late)) setStage("leave");
  }, [stage, held, ready, late]);

  if (stage === "gone") return null;
  const shown = stage === "in";
  const leaving = stage === "leave";
  const ease = "cubic-bezier(0.16, 1, 0.3, 1)";
  const logo = brand.wordmarkUrl ?? brand.markUrl;

  return (
    <div
      role="dialog"
      aria-label={`Bienvenida a ${brand.name}`}
      onClick={() => stage === "in" && setStage("leave")}
      className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden bg-pub-night"
      style={{ opacity: leaving ? 0 : 1, transition: `opacity ${reducedMotion ? 400 : LEAVE_MS}ms ease-in-out`, pointerEvents: leaving ? "none" : "auto" }}
    >
      {/* resplandor que respira */}
      <div
        aria-hidden
        className="pointer-events-none absolute h-[70vmin] w-[70vmin] rounded-full bg-pub-lime/10 blur-[110px]"
        style={{ opacity: shown ? 1 : 0, transform: `scale(${shown ? 1 : 0.4})`, transition: `all 2200ms ${ease}`, animation: shown ? "portal-breathe 3.2s ease-in-out 1.4s infinite" : undefined }}
      />
      {/* haz horizontal de luz */}
      <div
        aria-hidden
        className="pointer-events-none absolute h-px w-[min(86vw,720px)] bg-gradient-to-r from-transparent via-pub-lime to-transparent"
        style={{ opacity: shown ? 0.9 : 0, transform: `scaleX(${shown ? 1 : 0})`, transition: `all 1500ms ${ease} 200ms`, boxShadow: "0 0 24px 4px rgba(184,242,74,0.5)", top: "calc(50% + min(14vmin, 120px))" }}
      />
      <div
        className="relative flex flex-col items-center"
        style={{
          opacity: leaving ? 0 : shown ? 1 : 0,
          transform: `scale(${leaving ? 1.45 : shown ? 1 : 0.62})`,
          filter: leaving ? "blur(10px)" : shown ? "blur(0)" : "blur(14px)",
          transition: `all ${leaving ? LEAVE_MS : 1700}ms ${ease}`,
        }}
      >
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt={brand.name} className="h-auto max-h-[38vh] w-[min(72vw,460px)] object-contain drop-shadow-[0_0_48px_rgba(184,242,74,0.3)]" />
        ) : (
          <h1 className="max-w-[80vw] text-center font-[family-name:var(--font-oswald)] text-6xl uppercase tracking-wide text-pub-on-night drop-shadow-[0_0_48px_rgba(184,242,74,0.35)]">{brand.name}</h1>
        )}
        <p
          className="mt-6 text-xs font-medium uppercase tracking-[0.5em] text-pub-on-night-dim"
          style={{ opacity: shown && !leaving ? 1 : 0, transform: `translateY(${shown ? 0 : 12}px)`, transition: `all 900ms ease 900ms` }}
        >
          Ingreso privado
        </p>
      </div>
    </div>
  );
}
