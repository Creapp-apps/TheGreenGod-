"use client";

// Adaptado de Prestige UI (prestigeui.com), licencia MIT. Fuente: https://github.com/vora-aryan/Prestige-UI/blob/main/components/prestigeui/membership-card.tsx
// Cambios: tonos por plan (bronce, plata, oro, grafito), textos en español y la marca de la ONG.

import * as React from "react";
import { animate, motion, useInView, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { useBrandIdentity } from "@/components/brand/brand-identity";

export type MembershipTone = "bronce" | "plata" | "oro" | "grafito";

export interface MembershipCardProps {
  /** Nombre del miembro, impreso en la tarjeta. */
  name: string;
  /** Número de socio, grande. */
  number?: string;
  /** Plan, arriba a la derecha. */
  tier?: string;
  /** Desde cuándo es miembro. */
  since?: string;
  /** Marca arriba a la izquierda; por defecto, la de la ONG. */
  brand?: React.ReactNode;
  /** Material de la tarjeta. */
  tone?: MembershipTone;
  /** Pasa un destello de luz una vez al aparecer. */
  intro?: boolean;
  className?: string;
}

const MAX_TILT = 11; // grados
const SPRING = { stiffness: 170, damping: 20, mass: 0.6 };

const W = 856;
const H = 540;
const r1 = (n: number) => Math.round(n * 10) / 10;

function wavePath(i: number) {
  const base = 150 + i * 7.5;
  const phase = i * 0.32;
  let d = `M0 ${r1(base)}`;
  for (let x = 0; x <= W; x += 8) {
    const y = base + Math.sin(x / 58 + phase) * 22 + Math.sin(x / 23 + phase * 1.7) * 5;
    d += ` L${x} ${r1(y)}`;
  }
  return d;
}

function rosettePath(k: number) {
  const cx = 650;
  const cy = 262;
  const R = 112 - k * 9;
  const a = 26 - k * 1.2;
  const lobes = 18;
  const rot = k * 0.11;
  let d = "";
  for (let s = 0; s <= 720; s++) {
    const t = (s / 720) * Math.PI * 2;
    const r = R + a * Math.sin(lobes * t);
    d += `${s ? "L" : "M"}${r1(cx + r * Math.cos(t + rot))} ${r1(cy + r * Math.sin(t + rot))}`;
  }
  return d + "Z";
}

const PRINT_SVG = (() => {
  const waves = Array.from({ length: 14 }, (_, i) => wavePath(i)).join(" ");
  const rosette = Array.from({ length: 7 }, (_, k) => rosettePath(k)).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><g fill="none" stroke="#000" stroke-width="1.15"><path d="${waves}"/><path d="${rosette}"/></g></svg>`;
})();
const PRINT_MASK = `url("data:image/svg+xml;utf8,${encodeURIComponent(PRINT_SVG)}")`;

function subscribeReduced(callback: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

const DARK_FOIL = "linear-gradient(115deg, transparent 38%, #efe3c6 44%, #ffffff 48%, #cfe1ee 52%, #e4dac6 56%, transparent 62%)";
const LIGHT_FOIL = "linear-gradient(115deg, transparent 38%, #b8a272 44%, #8d8d8d 48%, #7f9cb3 52%, #b3a37c 56%, transparent 62%)";

const TONES = {
  grafito: {
    base: "linear-gradient(155deg, #3a3b3f 0%, #232427 46%, #17181a 100%)",
    brushed: "rgba(255,255,255,0.022)", ink: "rgba(255,255,255,0.92)", muted: "rgba(255,255,255,0.52)", print: "rgba(255,255,255,0.07)",
    edge: "rgba(255,255,255,0.22)", glare: "rgba(255,255,255,0.16)", foil: DARK_FOIL, foilBlend: "screen", foilOpacity: 0.62,
  },
  bronce: {
    base: "linear-gradient(155deg, #9a6a45 0%, #74482b 48%, #4d2f1a 100%)",
    brushed: "rgba(255,255,255,0.03)", ink: "rgba(255,246,235,0.94)", muted: "rgba(255,240,225,0.6)", print: "rgba(255,230,200,0.1)",
    edge: "rgba(255,230,200,0.3)", glare: "rgba(255,235,210,0.2)", foil: DARK_FOIL, foilBlend: "screen", foilOpacity: 0.6,
  },
  plata: {
    base: "linear-gradient(155deg, #eceef0 0%, #c4c7cc 50%, #a4a8af 100%)",
    brushed: "rgba(0,0,0,0.025)", ink: "rgba(20,22,26,0.9)", muted: "rgba(20,22,26,0.52)", print: "rgba(0,0,0,0.1)",
    edge: "rgba(255,255,255,0.9)", glare: "rgba(255,255,255,0.6)", foil: LIGHT_FOIL, foilBlend: "multiply", foilOpacity: 0.85,
  },
  oro: {
    base: "linear-gradient(155deg, #efd994 0%, #c9a24b 50%, #9a762a 100%)",
    brushed: "rgba(0,0,0,0.03)", ink: "rgba(40,28,6,0.92)", muted: "rgba(40,28,6,0.55)", print: "rgba(80,50,0,0.14)",
    edge: "rgba(255,246,210,0.9)", glare: "rgba(255,250,225,0.6)", foil: LIGHT_FOIL, foilBlend: "multiply", foilOpacity: 0.9,
  },
} as const;

export function MembershipCard({ name, number = "0000", tier = "Miembro", since = "", brand, tone = "grafito", intro = true, className }: MembershipCardProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const t = TONES[tone];
  const identity = useBrandIdentity();
  const reduce = React.useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
  const inView = useInView(ref, { once: true, amount: 0.6 });

  // Dónde está la luz (0 a 1): maneja la inclinación, el brillo y la lámina a la vez.
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const sx = useSpring(px, SPRING);
  const sy = useSpring(py, SPRING);
  const rotateY = useTransform(sx, [0, 1], [-MAX_TILT, MAX_TILT]);
  const rotateX = useTransform(sy, [0, 1], [MAX_TILT * 0.8, -MAX_TILT * 0.8]);
  const glareX = useTransform(sx, (v) => `${v * 100}%`);
  const glareY = useTransform(sy, (v) => `${v * 100}%`);
  const foilPos = useTransform([sx, sy], ([x, y]: number[]) => `${(0.82 - x * 0.74) * 100}% ${(0.82 - y * 0.74) * 100}%`);
  const shadowX = useTransform(sx, [0, 1], [10, -10]);
  const shadowY = useTransform(sy, [0, 1], [26, 14]);
  const shadow = useMotionTemplate`0 ${shadowY}px 40px -18px rgba(0,0,0,0.55), ${shadowX}px ${shadowY}px 24px -20px rgba(0,0,0,0.35)`;
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX} ${glareY}, ${t.glare}, transparent 55%)`;

  React.useEffect(() => {
    if (!intro || reduce || !inView) return;
    px.set(0.08);
    py.set(0.35);
    const a = animate(px, [0.08, 0.92, 0.5], { duration: 2.2, ease: [0.45, 0, 0.25, 1], times: [0, 0.7, 1], delay: 0.3 });
    const b = animate(py, [0.35, 0.6, 0.5], { duration: 2.2, ease: [0.45, 0, 0.25, 1], times: [0, 0.7, 1], delay: 0.3 });
    return () => {
      a.stop();
      b.stop();
    };
  }, [intro, reduce, inView, px, py]);

  const move = (event: React.PointerEvent) => {
    if (reduce) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    px.set(Math.min(1, Math.max(0, (event.clientX - r.left) / r.width)));
    py.set(Math.min(1, Math.max(0, (event.clientY - r.top) / r.height)));
  };
  const rest = () => {
    px.set(0.5);
    py.set(0.5);
  };

  return (
    <div
      ref={ref}
      className={cn("w-[420px] max-w-full touch-pan-y select-none [perspective:1000px]", className)}
      onPointerMove={move}
      onPointerLeave={rest}
      onPointerCancel={rest}
      onPointerUp={(e) => e.pointerType !== "mouse" && rest()}
    >
      <motion.div
        role="img"
        aria-label={`Tarjeta ${tier} de ${name}, socio N° ${number}${since ? `, desde ${since}` : ""}`}
        className="relative aspect-[85.6/54] w-full overflow-hidden [container-type:inline-size] will-change-transform"
        style={{
          rotateX: reduce ? 0 : rotateX,
          rotateY: reduce ? 0 : rotateY,
          borderRadius: "1.9% / 3.01%",
          background: t.base,
          boxShadow: reduce ? "0 22px 40px -18px rgba(0,0,0,0.5)" : shadow,
          transformStyle: "preserve-3d",
        }}
      >
        <div aria-hidden className="absolute inset-0" style={{ backgroundImage: `repeating-linear-gradient(0deg, ${t.brushed} 0 0.5px, transparent 0.5px 2px)` }} />
        <div aria-hidden className="absolute inset-0" style={{ background: t.print, WebkitMaskImage: PRINT_MASK, maskImage: PRINT_MASK, WebkitMaskSize: "100% 100%", maskSize: "100% 100%" }} />
        <motion.div
          aria-hidden
          className="absolute inset-0"
          style={{ mixBlendMode: t.foilBlend, backgroundImage: t.foil, backgroundSize: "260% 260%", backgroundPosition: reduce ? "50% 50%" : foilPos, opacity: t.foilOpacity, WebkitMaskImage: PRINT_MASK, maskImage: PRINT_MASK, WebkitMaskSize: "100% 100%", maskSize: "100% 100%" }}
        />
        {!reduce && <motion.div aria-hidden className="absolute inset-0 mix-blend-overlay" style={{ backgroundImage: glare }} />}
        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ borderRadius: "inherit", boxShadow: `inset 0 1px 0 ${t.edge}, inset 0 0 0 1px rgba(255,255,255,0.05)` }} />

        <div className="absolute inset-0 flex flex-col justify-between" style={{ padding: "6.5cqw 7cqw", color: t.ink }}>
          <div className="flex items-start justify-between">
            <div className="flex items-center font-medium" style={{ fontSize: "4.6cqw", gap: "2cqw", letterSpacing: "-0.01em" }}>
              {brand ?? <DefaultBrand name={identity.name} markUrl={identity.markUrl} />}
            </div>
            <span className="font-semibold uppercase" style={{ fontSize: "3cqw", color: t.muted, letterSpacing: "0.12em" }}>{tier}</span>
          </div>
          <div>
            <div className="tabular-nums" style={{ fontSize: "9.5cqw", fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1 }}>{number}</div>
            <div className="flex items-end justify-between" style={{ marginTop: "5cqw" }}>
              <div>
                <div style={{ fontSize: "2.7cqw", color: t.muted }}>Miembro</div>
                <div className="font-medium" style={{ fontSize: "4.2cqw", marginTop: "0.6cqw", letterSpacing: "-0.01em" }}>{name}</div>
              </div>
              {since ? (
                <div className="text-right">
                  <div style={{ fontSize: "2.7cqw", color: t.muted }}>Desde</div>
                  <div className="tabular-nums font-medium" style={{ fontSize: "4.2cqw", marginTop: "0.6cqw" }}>{since}</div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/** Marca de la ONG: su isotipo si lo cargó, o solo el nombre. */
function DefaultBrand({ name, markUrl }: { name: string; markUrl: string | null }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- isotipo de la ONG (URL pública firmada) */}
      {markUrl ? <img src={markUrl} alt="" style={{ height: "1.5em", width: "auto" }} /> : null}
      {name}
    </>
  );
}

export default MembershipCard;
