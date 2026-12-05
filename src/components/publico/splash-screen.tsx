"use client";

import { useEffect } from "react";
import { useBrandIdentity } from "@/components/brand/brand-identity";

const DURATION_MS = 2400;
const FADE_MS = 600;

// Splash de bienvenida: zoom-in del logo sobre fondo oscuro, una vez por sesión.
// Se puede saltar con un clic o Escape.
export function SplashScreen() {
  const brand = useBrandIdentity();
  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute("data-splash")) return;

    let fade: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      if (root.getAttribute("data-splash") !== "1") return;
      root.setAttribute("data-splash", "out");
      fade = setTimeout(() => root.removeAttribute("data-splash"), FADE_MS);
    };
    const timer = setTimeout(close, DURATION_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      clearTimeout(fade);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const skip = () => {
    const root = document.documentElement;
    if (root.getAttribute("data-splash") !== "1") return;
    root.setAttribute("data-splash", "out");
    setTimeout(() => root.removeAttribute("data-splash"), FADE_MS);
  };

  return (
    <div
      role="dialog"
      aria-label={`Bienvenida a ${brand.name}`}
      onClick={skip}
      className="tgg-splash fixed inset-0 z-[100] cursor-pointer items-center justify-center overflow-hidden bg-pub-night"
    >
      {/* Resplandor lima detrás del logo. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[60vmin] w-[60vmin] rounded-full bg-pub-lime/15 blur-[90px]"
      />
      <div className="tgg-splash-logo relative flex flex-col items-center">
        {brand.wordmarkUrl || brand.markUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={(brand.wordmarkUrl ?? brand.markUrl)!}
            alt={brand.name}
            className="h-auto max-h-[40vh] w-[min(72vw,460px)] object-contain drop-shadow-[0_0_48px_color-mix(in_srgb,var(--color-pub-lime)_28%,transparent)]"
          />
        ) : (
          <h2 className="max-w-[80vw] text-center font-pub-serif text-5xl font-semibold text-pub-on-night drop-shadow-[0_0_48px_color-mix(in_srgb,var(--color-pub-lime)_28%,transparent)]">{brand.name}</h2>
        )}
        <p className="tgg-splash-tag mt-2 text-sm font-medium uppercase tracking-[0.3em] text-pub-on-night-dim">
          Tu ONG más cerca
        </p>
      </div>
    </div>
  );
}
