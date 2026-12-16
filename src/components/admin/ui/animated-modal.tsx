"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

const noopSubscribe = () => () => {};

/** Movimiento único de todos los paneles del sistema (entrada y salida). */
export const SLIDE_OVER_TRANSITION = { type: "tween", duration: 0.34, ease: [0.22, 1, 0.36, 1] } as const;

/**
 * Panel lateral: fondo que se oscurece + panel que entra deslizándose desde la derecha.
 * Se monta dentro de <AnimatePresence> (lo hace AnimatedModal, o el padre si maneja la presencia).
 */
export function SlideOverPanel({
  label,
  labelledBy,
  role = "dialog",
  maxWidth = "max-w-md",
  busy = false,
  onBackdrop,
  children,
}: {
  label?: string;
  labelledBy?: string;
  role?: "dialog" | "alertdialog";
  maxWidth?: string;
  busy?: boolean;
  onBackdrop: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[80]">
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-black/40"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.25 }}
        onClick={() => !busy && onBackdrop()}
      />
      <motion.div
        role={role}
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        className={`absolute right-0 top-0 h-full w-full ${maxWidth} overflow-y-auto bg-white shadow-2xl`}
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={SLIDE_OVER_TRANSITION}
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Diálogo del panel: siempre un slide-in lateral (criterio global). `children` recibe `requestClose`:
 * usalo para cerrar con animación; `onClose` se llama al terminar la salida.
 */
export function AnimatedModal({
  onClose,
  label,
  role = "dialog",
  maxWidth = "max-w-md",
  busy = false,
  children,
}: {
  onClose: () => void;
  label: string;
  role?: "dialog" | "alertdialog";
  maxWidth?: string;
  busy?: boolean;
  children: (requestClose: (after?: unknown) => void) => ReactNode;
}) {
  const [open, setOpen] = useState(true);
  // `after` (opcional) corre cuando la salida terminó: sirve para borrar/refrescar sin cortar la animación.
  const [after, setAfter] = useState<(() => void) | null>(null);
  const requestClose = useCallback((cb?: unknown) => {
    // Como onClick recibe el evento: solo cuenta si es una función.
    if (typeof cb === "function") setAfter(() => cb as () => void);
    setOpen(false);
  }, []);

  const handleExit = useCallback(() => {
    onClose();
    after?.();
  }, [onClose, after]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Un desplegable abierto (selector, calendario) usa Escape para cerrarse a sí mismo.
      if (e.key === "Escape" && !busy && !document.querySelector('[role="listbox"]')) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy]);

  // En el body: si el diálogo se abre dentro de una fila o tarjeta con transform/animación, su «fixed» quedaría encerrado ahí
  // (recortado, parpadeando) en vez de cubrir la pantalla.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!isClient) return null;

  return createPortal(
    <MotionConfig reducedMotion="user">
      <AnimatePresence onExitComplete={handleExit}>
        {open && (
          <SlideOverPanel key="panel" label={label} role={role} maxWidth={maxWidth} busy={busy} onBackdrop={requestClose}>
            {children(requestClose)}
          </SlideOverPanel>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}
