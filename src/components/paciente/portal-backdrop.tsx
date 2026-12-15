"use client";

// Fondo del portal del paciente: resplandor + anillos orbitales. Ocupa toda la pantalla, detrás del contenido.
// Cada anillo es su propio elemento con `transform: rotate` (se anima en la GPU, sin repintar nada) y no hay paralaje por
// JavaScript ni filtros: las versiones con SVG animado a mano y `backdrop-filter` encima parpadeaban en Chromium.

const LIME = "var(--color-pub-lime)";
const NIGHT = "var(--color-pub-night)";
const RING_RADII = [300, 372, 452, 542, 644, 758, 884, 1000];
const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;
/** Un radio del dibujo original (viewBox de 2000) pasa a vmax: el anillo más grande llena la pantalla. */
const vmax = (r: number) => `${((r * 2) / 2000) * 125}vmax`;

const keyframes = `
@keyframes pb-orbit { to { transform: rotate(360deg) } }
@keyframes pb-wave { 0% { transform: scale(1); opacity: 0 } 10% { opacity: .5 } 100% { transform: scale(3.3); opacity: 0 } }
@media (prefers-reduced-motion: reduce) { .pb-anim { animation: none !important } }
`;

export function PortalBackdrop({ boost = false }: { boost?: boolean }) {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <style>{keyframes}</style>
      <div className="absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 48%, ${mix(LIME, 13)}, transparent 70%)` }} />
      <div className="absolute inset-0 transition-opacity duration-700" style={{ opacity: boost ? 1 : 0.8 }}>
        {[0, 3.5].map((delay) => (
          <div key={delay} className="pb-anim absolute top-1/2 left-1/2 -ml-[18.75vmax] -mt-[18.75vmax] rounded-full border-2 will-change-transform" style={{ width: vmax(300), height: vmax(300), borderColor: mix(LIME, 60), animation: `pb-wave 7s ease-out ${delay}s infinite` }} />
        ))}
        {RING_RADII.map((r, i) => {
          const len = 9 + (i % 3) * 5;
          const size = vmax(r);
          const px = r * 0.018; // px por unidad del viewBox con una pantalla de ~1440: así el trazo se ve igual de fino en todos los anillos
          return (
            <div key={r} className="absolute top-1/2 left-1/2" style={{ width: size, height: size, marginLeft: `calc(${size} / -2)`, marginTop: `calc(${size} / -2)` }}>
              <svg viewBox="0 0 100 100" className="pb-anim size-full will-change-transform" style={{ animation: `pb-orbit ${38 + i * 12}s linear ${-i * 7.3}s infinite ${i % 2 ? "reverse" : "normal"}` }}>
                <circle cx="50" cy="50" r="49.5" fill="none" strokeWidth={2 / px} style={{ stroke: mix(LIME, 17) }} />
                <circle cx="50" cy="50" r="49.5" fill="none" strokeWidth={4 / px} strokeLinecap="round" pathLength={100} strokeDasharray={`${len} ${100 - len}`} style={{ stroke: mix(LIME, 70) }} />
              </svg>
            </div>
          );
        })}
      </div>
      <div className="absolute inset-0" style={{ background: `radial-gradient(80% 70% at 50% 50%, transparent 40%, ${NIGHT} 100%)` }} />
    </div>
  );
}
