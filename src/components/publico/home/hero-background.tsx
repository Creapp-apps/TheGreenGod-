"use client";

import { prefersReducedMotion } from "@/lib/publico/motion";

// Fondo animado del hero: auroras verdes que derivan + un barrido que gira +
// hojas que suben meciéndose. Sin busto. Respeta prefers-reduced-motion.
// Densidad alta, valores deterministas (sin random → sin mismatch de hidratación).
// delay NEGATIVO = cada hoja arranca en un punto distinto de su recorrido, así
// no spawnean todas en fila: a cualquier instante están repartidas por toda la altura.
const LEAVES = Array.from({ length: 60 }, (_, i) => {
  const dur = 12 + ((i * 7) % 16);
  return {
    left: `${(i * 97 + 4) % 100}%`,
    size: 8 + ((i * 11) % 16),
    dur,
    delay: -((i * 13) % dur),
  };
});

function Leaf({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 20C4 11 11 4 20 4C20 13 13 20 4 20Z"
        fill="currentColor"
        opacity="0.85"
      />
      <path d="M6 18C10 14 14 10 18 6" stroke="#0f2a1e" strokeWidth="1" opacity="0.5" />
    </svg>
  );
}

export function HeroBackground() {
  const reduced = prefersReducedMotion();
  const anim = (value: string) => (reduced ? undefined : value);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Barrido cónico que gira muy lento, muy difuminado para que lea como
          gradiente suave y no como bordes rectos */}
      <div
        className="tgg-anim absolute left-1/2 top-1/2 h-[160%] w-[160%] -translate-x-1/2 -translate-y-1/2 opacity-50 blur-[90px]"
        style={{
          background:
            "conic-gradient(from 0deg, transparent 0deg, rgba(184,242,74,0.12) 90deg, transparent 180deg, rgba(44,117,84,0.16) 270deg, transparent 360deg)",
          animation: anim("tgg-spin 46s linear infinite"),
        }}
      />

      {/* Auroras que derivan */}
      <div
        className="tgg-anim absolute -left-[14%] -top-[24%] h-[62vmax] w-[62vmax] rounded-full bg-pub-lime/20 blur-[110px]"
        style={{ animation: anim("tgg-aurora 15s ease-in-out infinite") }}
      />
      <div
        className="tgg-anim absolute -right-[18%] top-[-10%] h-[58vmax] w-[58vmax] rounded-full bg-pub-green-600/35 blur-[120px]"
        style={{ animation: anim("tgg-aurora2 18s ease-in-out infinite") }}
      />
      <div
        className="tgg-anim absolute left-1/3 -bottom-[30%] h-[52vmax] w-[52vmax] rounded-full bg-pub-green-700/40 blur-[120px]"
        style={{ animation: anim("tgg-aurora3 22s ease-in-out infinite") }}
      />

      {/* Hojas que suben meciéndose */}
      {!reduced &&
        LEAVES.map((l, i) => (
          <span
            key={i}
            className="absolute bottom-0 text-pub-lime/60"
            style={{ left: l.left, animation: `tgg-leaf ${l.dur}s linear ${l.delay}s infinite` }}
          >
            <Leaf size={l.size} />
          </span>
        ))}

      {/* Velo para mantener legible el texto (más oscuro a la izquierda) */}
      <div className="absolute inset-0 bg-gradient-to-r from-pub-night via-pub-night/75 to-pub-night/35" />
    </div>
  );
}
