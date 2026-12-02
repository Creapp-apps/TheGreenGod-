"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/**
 * Anima los hijos marcados con `data-rv` al entrar en pantalla. Con `scrub` el avance queda
 * atado al scroll (entran al ritmo en que se baja); sin `scrub` se disparan una sola vez.
 */
export function ScrollReveal({
  children,
  className,
  scrub = false,
  y = 70,
  stagger = 0.12,
}: {
  children: React.ReactNode;
  className?: string;
  scrub?: boolean;
  y?: number;
  stagger?: number;
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    gsap.registerPlugin(ScrollTrigger);
    const items = el.querySelectorAll("[data-rv]");
    if (!items.length) return;
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from(items, {
        y,
        opacity: 0,
        scale: scrub ? 0.95 : 1,
        stagger,
        ease: "power3.out",
        duration: 0.9,
        scrollTrigger: scrub
          ? { trigger: el, start: "top 92%", end: "top 40%", scrub: 0.8 }
          : { trigger: el, start: "top 85%", once: true },
      });
    });
    return () => mm.revert();
  }, [scrub, y, stagger]);

  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}
