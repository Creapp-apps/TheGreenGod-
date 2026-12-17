"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { holdProgress } from "./hold-progress";

/**
 * Botón destructivo que hay que MANTENER apretado (3 s por defecto) mientras una barra se llena.
 * Soltar antes cancela y la barra vuelve a cero. Funciona con mouse, dedo y teclado (Espacio/Enter).
 */
export function HoldToConfirmButton({
  label,
  holdingLabel = "Seguí apretando…",
  holdMs = 3000,
  pending = false,
  disabled = false,
  onConfirm,
  className,
  fillClassName = "bg-red-600/90",
  pendingLabel = "Eliminando…",
  icon,
}: {
  label: string;
  holdingLabel?: string;
  holdMs?: number;
  pending?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  className?: string;
  /** Color de la barra que se llena (por defecto rojo, de «eliminar»). */
  fillClassName?: string;
  pendingLabel?: string;
  /** Ícono de la izquierda (por defecto un tacho). */
  icon?: React.ReactNode;
}) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const raf = useRef<number | null>(null);
  const startedAt = useRef(0);
  const fired = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  useEffect(() => {
    onConfirmRef.current = onConfirm;
  });

  const stop = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setHolding(false);
  }, []);

  const cancel = useCallback(() => {
    stop();
    if (!fired.current) setProgress(0);
  }, [stop]);

  const start = useCallback(() => {
    if (disabled || pending || raf.current !== null) return;
    fired.current = false;
    startedAt.current = performance.now();
    setHolding(true);
    const tick = (now: number) => {
      const p = holdProgress(now - startedAt.current, holdMs);
      setProgress(p);
      if (p >= 1) {
        fired.current = true;
        raf.current = null;
        setHolding(false);
        onConfirmRef.current();
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [disabled, pending, holdMs]);

  useEffect(() => () => stop(), [stop]);
  // Si el padre vuelve a habilitar el botón (p. ej. falló la acción), la barra arranca de cero.
  useEffect(() => {
    if (!pending) {
      fired.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicio de la barra al terminar la acción
      setProgress(0);
    }
  }, [pending]);

  const seconds = Math.max(0, Math.ceil((1 - progress) * (holdMs / 1000)));

  return (
    <button
      type="button"
      disabled={disabled || pending}
      aria-label={`${label}. Mantené apretado ${holdMs / 1000} segundos para confirmar.`}
      onPointerDown={(e) => {
        if (e.button === 0 || e.pointerType !== "mouse") start();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onBlur={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") cancel();
      }}
      className={cn(
        "relative flex min-h-11 touch-none select-none items-center justify-center gap-2 overflow-hidden rounded-md border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("absolute inset-y-0 left-0", fillClassName)}
        style={{ width: `${progress * 100}%`, transition: holding ? "none" : "width 200ms ease-out" }}
      />
      <span className={cn("relative z-10 flex items-center gap-2 transition-colors", progress > 0.5 && "text-white")}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : (icon ?? <Trash2 className="size-4" />)}
        {pending ? pendingLabel : holding ? `${holdingLabel} ${seconds}s` : label}
      </span>
      <span className="sr-only" role="status" aria-live="polite">
        {holding ? `Faltan ${seconds} segundos` : ""}
      </span>
    </button>
  );
}
