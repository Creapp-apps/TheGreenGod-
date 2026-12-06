"use client";

import { useEffect, useState } from "react";

const STEPS = ["Preparando el invernadero…", "Encendiendo las luces…", "Regando el sendero…", "Ya casi estamos…"];
const STEP_MS = 2400;
const SLOW_MS = 8000;
const SLOW_TEXT = "Está tardando más de lo normal. No recargues, seguimos cargando.";

/**
 * Estado de carga animado: mensajes que rotan y una barra de luz que se desliza (solo transform/opacity, así sigue
 * moviéndose aunque el hilo principal esté ocupado montando la escena). Si pasa mucho tiempo avisa que no hay que recargar.
 * `steps` permite otro guion (p. ej. al pasar al sitio).
 */
export function LoadingStatus({ steps = STEPS, className = "" }: { steps?: readonly string[]; className?: string }) {
  const [i, setI] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const step = setInterval(() => setI((n) => Math.min(n + 1, steps.length - 1)), STEP_MS);
    const late = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearInterval(step);
      clearTimeout(late);
    };
  }, [steps.length]);

  const text = slow ? SLOW_TEXT : steps[i];
  return (
    <div role="status" aria-live="polite" className={`flex flex-col items-center gap-3 ${className}`}>
      <div aria-hidden className="relative h-px w-40 overflow-hidden rounded-full bg-white/10">
        <span className="portal-bar absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-pub-lime to-transparent" />
      </div>
      <p key={text} className="portal-msg max-w-[80vw] text-center text-sm tracking-wide text-pub-on-night-dim">
        {text}
      </p>
    </div>
  );
}
