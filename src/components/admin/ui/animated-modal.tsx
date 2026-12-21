"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, MotionConfig, motion } from "motion/react";

const noopSubscribe = () => () => {};

/** Movimiento único de todos los paneles del sistema (entrada y salida). */
export const SLIDE_OVER_TRANSITION = { type: "tween", duration: 0.34, ease: [0.22, 1, 0.36, 1] } as const;

/** Entrada/salida de las tarjetas centrales: se deslizan desde abajo con un leve zoom. */
export const CENTER_TRANSITION = { type: "tween", duration: 0.38, ease: [0.22, 1, 0.36, 1] } as const;

export type Placement = "center" | "side";

/**
 * Hoja del panel: fondo que se oscurece + tarjeta flotante central que entra deslizándose (por defecto,
 * para todo diálogo que ejecuta una acción) o panel lateral derecho (`placement="side"`, hoy sin uso).
 * Se monta dentro de <AnimatePresence> (lo hace AnimatedModal, o el padre si maneja la presencia).
 */
export function SlideOverPanel({
  label,
  labelledBy,
  role = "dialog",
  maxWidth = "max-w-md",
  busy = false,
  placement = "center",
  onBackdrop,
  children,
}: {
  label?: string;
  labelledBy?: string;
  role?: "dialog" | "alertdialog";
  maxWidth?: string;
  busy?: boolean;
  placement?: Placement;
  onBackdrop: () => void;
  children: ReactNode;
}) {
  const center = placement === "center";
  return (
    <div className={center ? "fixed inset-0 z-[80] flex items-center justify-center p-4" : "fixed inset-0 z-[80]"}>
      <motion.div
        aria-hidden="true"
        className={center ? "absolute inset-0 bg-black/45 backdrop-blur-[2px]" : "absolute inset-0 bg-black/40"}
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
        className={center
          ? `relative max-h-[calc(100dvh-2rem)] w-full ${maxWidth} overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-2xl`
          : `absolute right-0 top-0 h-full w-full ${maxWidth} overflow-y-auto bg-white shadow-2xl`}
        initial={center ? { opacity: 0, y: 56, scale: 0.97 } : { x: "100%" }}
        animate={center ? { opacity: 1, y: 0, scale: 1 } : { x: 0 }}
        exit={center ? { opacity: 0, y: 32, scale: 0.98 } : { x: "100%" }}
        transition={center ? CENTER_TRANSITION : SLIDE_OVER_TRANSITION}
      >
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Diálogo del panel: modal central flotante con slide-in suave (criterio global); `placement="side"` solo para
 * cajones de detalle. `children` recibe `requestClose`:
 * usalo para cerrar con animación; `onClose` se llama al terminar la salida.
 */
export function AnimatedModal({
  onClose,
  label,
  role = "dialog",
  maxWidth = "max-w-md",
  busy = false,
  placement = "center",
  children,
}: {
  onClose: () => void;
  label: string;
  role?: "dialog" | "alertdialog";
  maxWidth?: string;
  busy?: boolean;
  placement?: Placement;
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
          <SlideOverPanel key="panel" label={label} role={role} maxWidth={maxWidth} busy={busy} placement={placement} onBackdrop={requestClose}>
            {children(requestClose)}
          </SlideOverPanel>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body,
  );
}
