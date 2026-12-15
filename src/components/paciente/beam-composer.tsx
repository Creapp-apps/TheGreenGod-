"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Lock, SendHorizontal } from "lucide-react";
import { useReducedMotion } from "motion/react";

export type BeamPhase = "idle" | "listening" | "thinking" | "speaking";

// Por fase (idle, listening, thinking, speaking): ancho de la luz (fracción del ancho), brillo y altura de las ondas.
const SPAN = [0.16, 0.6, 0.3, 0.5];
const BRIGHT = [0.4, 0.6, 0.9, 0.7];
const WAVE = [0.05, 0.55, 0.4, 0.7];
const POINTS = 96;
const REACH = 22; // px que la luz sube desde el borde inferior

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const bump = (p: number) => 0.5 + 0.5 * Math.cos(2 * Math.PI * p);

/**
 * Tarjeta de entrada del chat guiado: arriba las respuestas rápidas, abajo una barra de «prompt» bloqueada (el socio nunca escribe)
 * y una luz fina sobre el borde inferior que reacciona a la fase de la conversación: escucha, piensa o habla.
 * Inspirada en HandoffBeam (21st.dev), reducida a lo que se usa y tomando el color de la marca (`text-pub-lime`).
 */
export function BeamComposer({ phase, hint, children }: { phase: BeamPhase; hint: string; children: ReactNode }) {
  const reduced = useReducedMotion() ?? false;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    const el = root.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const c2 = cv.getContext("2d");
    if (!c2) return;
    const ctx: CanvasRenderingContext2D = c2;
    const w = [0, 1, 0, 0];
    let cssW = 0;
    let color = "";
    let raf = 0;
    let last = performance.now();
    let clock = 0;
    let shimmer = 0;
    const ys = new Float32Array(POINTS + 1);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = el.clientWidth;
      cv.width = Math.max(1, Math.round(cssW * dpr));
      cv.height = Math.round(REACH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      color = getComputedStyle(cv).color;
    };
    resize();
    const ro = new ResizeObserver(() => { resize(); if (reduced) draw(0); });
    ro.observe(el);

    function draw(dt: number) {
      if (cssW <= 0) return;
      clock += dt;
      const target = ["idle", "listening", "thinking", "speaking"].indexOf(phaseRef.current);
      const k = reduced ? 1 : 1 - Math.exp(-dt * 4);
      for (let i = 0; i < 4; i++) w[i] += ((i === target ? 1 : 0) - w[i]) * k;
      shimmer += dt * (0.35 + 0.65 * w[2]);
      const shimmerAt = -1.4 + 2.8 * ((shimmer / 1.5) % 1);
      const t = reduced ? 0.8 : clock;
      const span = Math.max(8, cssW * w.reduce((s, x, i) => s + x * SPAN[i], 0));
      const bright = clamp01(w.reduce((s, x, i) => s + x * BRIGHT[i], 0) + 0.08 * w[0] * Math.sin(t * 1.2));
      const amp = REACH * 0.7 * w.reduce((s, x, i) => s + x * WAVE[i], 0);
      for (let i = 0; i <= POINTS; i++) {
        const u = (i / POINTS) * 2 - 1;
        const d = Math.sqrt(u * u + 0.004);
        const win = (1 - u * u) ** 2;
        const listen = 0.2 + 0.8 * bump(1.1 * d + 0.55 * t);
        const speak = (0.3 + 0.7 * bump(1.25 * d - 0.62 * t)) * (0.55 + 0.45 * Math.sin(t * 3.1));
        const sd = (u - shimmerAt) / 0.35;
        const think = 0.2 + 0.8 * Math.exp(-sd * sd);
        ys[i] = amp * win * (w[1] * listen + w[3] * speak + w[2] * think + w[0] * 0.3);
      }
      const x0 = Math.max(0, cssW / 2 - span / 2);
      const base = REACH - 1;
      ctx.clearRect(0, 0, cssW, REACH);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [lw, a] of [[6, 0.07], [2.4, 0.26], [1, 1]] as const) {
        ctx.globalAlpha = a * bright;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let i = 0; i <= POINTS; i++) {
          const x = x0 + (i / POINTS) * span;
          if (i === 0) ctx.moveTo(x, base - ys[i]);
          else ctx.lineTo(x, base - ys[i]);
        }
        ctx.stroke();
      }
      // Los extremos se desvanecen: solo queda el centro de la luz.
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "destination-in";
      const g = ctx.createLinearGradient(x0, 0, x0 + span, 0);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.5, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cssW, REACH);
      ctx.globalCompositeOperation = "source-over";
    }

    if (reduced) draw(0);
    else {
      const loop = (now: number) => {
        draw(Math.min(0.05, (now - last) / 1000));
        last = now;
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [reduced]);

  return (
    <div ref={root} data-phase={phase} className="relative overflow-hidden rounded-[2rem] border border-pub-on-night/12 bg-pub-night-2/75 shadow-[inset_0_1px_0_0_color-mix(in_oklab,var(--color-pub-on-night)_14%,transparent)]">
      <div className="space-y-4 p-4 sm:p-5">{children}</div>
      <div className="mx-3 mb-4 flex h-14 items-center gap-2 rounded-full border border-pub-on-night/12 bg-pub-night/60 py-2 pr-2 pl-5 sm:mx-4" aria-hidden="true">
        <Lock className="size-4 shrink-0 text-pub-on-night-dim" />
        <p className="min-w-0 flex-1 truncate text-[15px] text-pub-on-night-dim">{hint}</p>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-pub-on-night/8 text-pub-on-night-dim"><SendHorizontal className="size-[18px]" /></span>
      </div>
      <p className="sr-only" role="status">{hint}</p>
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 block text-pub-lime" style={{ width: "100%", height: REACH }} />
    </div>
  );
}
