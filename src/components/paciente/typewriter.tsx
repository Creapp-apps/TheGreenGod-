"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";

/**
 * Texto que se escribe letra a letra. Reserva el espacio del texto completo (sin saltos de layout) y deja el cursor
 * parpadeando mientras escribe. Con movimiento reducido aparece entero. `delay` y `speed` en milisegundos.
 */
export function Typewriter({ text, delay = 0, speed = 38, caret = true, className }: { text: string; delay?: number; speed?: number; caret?: boolean; className?: string }) {
  const prefersReduced = useReducedMotion() ?? false;
  const [mounted, setMounted] = useState(false);
  const [n, setN] = useState(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  const instant = mounted && prefersReduced;
  useEffect(() => {
    if (!mounted) return;
    if (instant) {
      setN(text.length);
      return;
    }
    setN(0);
    let tick: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      let i = 0;
      tick = setInterval(() => {
        i += 1;
        setN(i);
        if (i >= text.length && tick) clearInterval(tick);
      }, speed);
    }, delay);
    return () => {
      clearTimeout(start);
      if (tick) clearInterval(tick);
    };
  }, [mounted, instant, text, delay, speed]);

  const writing = n < text.length;
  return (
    <span className={className} aria-label={text}>
      <span aria-hidden="true">
        {text.slice(0, n)}
        {caret && writing && n > 0 && <span className="ml-px inline-block w-[0.08em] animate-pulse bg-current align-baseline">&#8203;</span>}
        <span className="invisible">{text.slice(n)}</span>
      </span>
    </span>
  );
}
