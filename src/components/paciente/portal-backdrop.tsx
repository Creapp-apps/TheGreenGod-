"use client";

import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";

// Fondo del portal del paciente: resplandor + anillos orbitales con paralaje. Ocupa toda la pantalla, detrás del contenido.

const LIME = "var(--color-pub-lime)";
const NIGHT = "var(--color-pub-night)";
const RING_RADII = [300, 372, 452, 542, 644, 758, 884, 1000];
const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;

const keyframes = `
@keyframes pb-orbit { to { transform: rotate(360deg) } }
@keyframes pb-wave { 0% { transform: scale(1); opacity: 0 } 10% { opacity: .55 } 100% { transform: scale(3.3); opacity: 0 } }
`;

export function PortalBackdrop({ boost = false }: { boost?: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || reduced) return;
    let frame = 0, px = 0, py = 0, tx = 0, ty = 0;
    const move = (e: PointerEvent) => { tx = (e.clientX / window.innerWidth) * 2 - 1; ty = (e.clientY / window.innerHeight) * 2 - 1; };
    const tick = () => {
      px += (tx - px) * 0.05; py += (ty - py) * 0.05;
      el.style.setProperty("--tx", `${px * -14}px`);
      el.style.setProperty("--ty", `${py * -10}px`);
      frame = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", move);
    frame = requestAnimationFrame(tick);
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, [reduced]);

  return (
    <div ref={root} aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <style>{keyframes}</style>
      <div className="absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 48%, ${mix(LIME, 13)}, transparent 70%)` }} />
      <svg viewBox="0 0 2000 2000" className="absolute top-1/2 left-1/2 size-[125vmax] max-w-none [transform:translate(calc(-50%+var(--tx,0px)),calc(-50%+var(--ty,0px)))] transition-opacity duration-700" style={{ opacity: boost ? 1 : 0.8 }}>
        <defs>
          <linearGradient id="pb-arc" gradientUnits="userSpaceOnUse" x1="300" y1="300" x2="1700" y2="1700">
            <stop style={{ stopColor: LIME }} />
            <stop offset=".6" style={{ stopColor: mix(LIME, 45) }} />
            <stop offset="1" style={{ stopColor: mix(LIME, 15) }} />
          </linearGradient>
        </defs>
        <circle cx="1000" cy="1000" r="300" fill="none" strokeWidth="2" style={{ stroke: mix(LIME, 70), transformOrigin: "1000px 1000px", animation: "pb-wave 7s ease-out infinite" }} />
        <circle cx="1000" cy="1000" r="300" fill="none" strokeWidth="2" style={{ stroke: mix(LIME, 70), transformOrigin: "1000px 1000px", animation: "pb-wave 7s ease-out 3.5s infinite" }} />
        {RING_RADII.map((r, i) => {
          const len = 9 + (i % 3) * 5;
          return (
            <g key={r}>
              <circle cx="1000" cy="1000" r={r} fill="none" strokeWidth="2.5" style={{ stroke: mix(LIME, 17) }} />
              <circle cx="1000" cy="1000" r={r} fill="none" strokeWidth="5" strokeLinecap="round" pathLength={100} strokeDasharray={`${len} ${100 - len}`} stroke="url(#pb-arc)" style={{ transformOrigin: "1000px 1000px", animation: `pb-orbit ${38 + i * 12}s linear ${-i * 7.3}s infinite ${i % 2 ? "reverse" : "normal"}` }} />
            </g>
          );
        })}
      </svg>
      <div className="absolute inset-0" style={{ background: `radial-gradient(80% 70% at 50% 50%, transparent 40%, ${NIGHT} 100%)` }} />
    </div>
  );
}
