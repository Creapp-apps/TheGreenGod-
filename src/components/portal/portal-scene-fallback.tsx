"use client";

import { useEffect, useMemo, useRef } from "react";
import gsap from "gsap";
import { orbArc } from "@/lib/portal/arc";
import type { SceneProps } from "./scene-types";

const W = 600; // ancho del pasillo (px)
const H = 400; // alto
const D = 2400; // largo
const grid =
  "repeating-linear-gradient(0deg, rgba(184,242,74,.4) 0 1px, transparent 1px 80px), repeating-linear-gradient(90deg, rgba(184,242,74,.4) 0 1px, transparent 1px 80px)";
const fade = "linear-gradient(to var(--to), black 0%, transparent 100%)";

/** Escena B: pasillo con CSS 3D + GSAP. Respaldo de la escena A (mismo contrato de props). */
export function PortalSceneFallback({ capacity, taken, claimedSeq, crossing, reducedMotion, onCrossed }: SceneProps) {
  const root = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const door = useRef<HTMLDivElement>(null);
  const hud = useRef<HTMLDivElement>(null);
  const crossed = useRef(false);
  const onCrossedRef = useRef(onCrossed);
  useEffect(() => {
    onCrossedRef.current = onCrossed;
  }, [onCrossed]);
  const orbs = useMemo(() => orbArc(capacity, 1, 140), [capacity]);
  const takenSet = useMemo(() => new Set(taken), [taken]);

  // Parallax suave con el puntero (sin movimiento con reduced-motion).
  useEffect(() => {
    if (reducedMotion || !world.current) return;
    const ctx = gsap.context(() => {
      const rx = gsap.quickTo(world.current, "rotationX", { duration: 0.9, ease: "power3.out" });
      const ry = gsap.quickTo(world.current, "rotationY", { duration: 0.9, ease: "power3.out" });
      const move = (e: PointerEvent) => {
        ry(((e.clientX / window.innerWidth) - 0.5) * 8);
        rx(-((e.clientY / window.innerHeight) - 0.5) * 5);
      };
      window.addEventListener("pointermove", move);
      return () => window.removeEventListener("pointermove", move);
    }, root);
    return () => ctx.revert();
  }, [reducedMotion]);

  // Avance hacia la puerta.
  useEffect(() => {
    if (!crossing || crossed.current) return;
    const finish = () => {
      if (crossed.current) return;
      crossed.current = true;
      onCrossedRef.current();
    };
    const ctx = gsap.context(() => {
      if (reducedMotion) {
        gsap.to(root.current, { opacity: 0, duration: 0.4, onComplete: finish });
        return;
      }
      gsap.to(hud.current, { opacity: 0, duration: 0.6 });
      gsap.timeline({ onComplete: finish })
        .to(world.current, { z: D - 500, duration: 2.4, ease: "power2.in" }, 0)
        .to(door.current, { boxShadow: "0 0 400px 260px rgba(184,242,74,.95)", duration: 2.4, ease: "power2.in" }, 0);
    }, root);
    return () => ctx.revert();
  }, [crossing, reducedMotion]);

  return (
    <div ref={root} aria-hidden className="absolute inset-0 overflow-hidden" style={{ perspective: 800, perspectiveOrigin: "50% 36%" }}>
      <div ref={world} className="absolute left-1/2 top-[36%] size-0" style={{ transformStyle: "preserve-3d" }}>
        {/* piso */}
        <div className="absolute" style={{ left: -W / 2, top: H / 2, width: W, height: D, transformOrigin: "50% 0", transform: "rotateX(-90deg)", backgroundImage: grid, WebkitMaskImage: fade, maskImage: fade, ["--to" as string]: "bottom" }} />
        {/* techo */}
        <div className="absolute" style={{ left: -W / 2, top: -H / 2 - D, width: W, height: D, transformOrigin: "50% 100%", transform: "rotateX(90deg)", backgroundImage: grid, WebkitMaskImage: fade, maskImage: fade, ["--to" as string]: "top", opacity: 0.5 }} />
        {/* paredes */}
        <div className="absolute" style={{ left: -W / 2, top: -H / 2, width: D, height: H, transformOrigin: "0 50%", transform: "rotateY(90deg)", backgroundImage: grid, WebkitMaskImage: fade, maskImage: fade, ["--to" as string]: "right", opacity: 0.7 }} />
        <div className="absolute" style={{ left: W / 2 - D, top: -H / 2, width: D, height: H, transformOrigin: "100% 50%", transform: "rotateY(-90deg)", backgroundImage: grid, WebkitMaskImage: fade, maskImage: fade, ["--to" as string]: "left", opacity: 0.7 }} />
        {/* puerta */}
        <div
          ref={door}
          className="absolute rounded-t-[120px]"
          style={{
            left: -130, top: -210, width: 260, height: 420, transform: `translateZ(${-D}px)`,
            background: "linear-gradient(to top, #eaffc0, #b8f24a 60%, #7fd21f)",
            boxShadow: "0 0 120px 50px rgba(184,242,74,.55)",
          }}
        />
      </div>

      {/* niebla verde */}
      <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% 36%, transparent 15%, rgba(15,42,30,.65) 60%, #0f2a1e 100%)" }} />

      {/* 30 orbes: encendido = libre, apagado = gastado */}
      <div ref={hud} className="pointer-events-none absolute inset-x-0 top-[6%] mx-auto h-[26%] w-[min(92vw,720px)]">
        {orbs.map((o, i) => {
          const n = i + 1;
          const gone = takenSet.has(n);
          const mine = claimedSeq === n;
          return (
            <span
              key={n}
              className="absolute size-3 -translate-x-1/2 rounded-full transition-all duration-700 sm:size-3.5"
              style={{
                left: `${(50 + o.x * 46).toFixed(3)}%`,
                top: `${(100 - o.y * 100).toFixed(3)}%`,
                background: mine ? "#eaffc0" : gone ? "#16382a" : "#b8f24a",
                boxShadow: mine ? "0 0 26px 10px rgba(234,255,192,.9)" : gone ? "none" : "0 0 14px 3px rgba(184,242,74,.65)",
                transform: `translateX(-50%) scale(${mine ? 1.6 : gone ? 0.7 : 1})`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
