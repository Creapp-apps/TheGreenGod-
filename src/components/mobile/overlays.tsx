"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Diálogo nativo <dialog>: foco atrapado, Escape y fondo inerte sin dependencias. */
function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.addEventListener("close", onClose);
    return () => d.removeEventListener("close", onClose);
  }, [onClose]);
  return ref;
}

/** Popup central (Congratulations / Rating): tarjeta blanca de 343 px sobre velo verde. */
export function Popup({
  open,
  onClose,
  title,
  description,
  icon,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: ReactNode;
  /** Botón primario y acción secundaria. */
  children: ReactNode;
}) {
  const ref = useDialog(open, onClose);
  const id = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[calc(100%-2rem)] max-w-[343px] rounded-lg bg-white p-8 text-center text-m-ink shadow-2xl backdrop:bg-m-primary/90 open:animate-in open:fade-in open:zoom-in-95"
    >
      {icon}
      <h2 id={id} className={cn("font-pub-serif text-[30px] font-semibold leading-9", icon && "mt-6")}>
        {title}
      </h2>
      {description ? <p className="mt-4 text-base leading-snug text-m-body">{description}</p> : null}
      <div className="mt-8 flex flex-col gap-2">{children}</div>
    </dialog>
  );
}

/** Cajón inferior con asa (Drawer): sube desde abajo sobre un velo oscuro. */
export function BottomDrawer({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const ref = useDialog(open, onClose);
  const id = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 mt-auto w-full max-w-none bg-transparent p-0 backdrop:bg-black/60 open:animate-in open:slide-in-from-bottom"
    >
      <div className="mx-auto w-full max-w-[430px] max-h-[85dvh] overflow-y-auto rounded-t-[28px] bg-white px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 text-center text-m-ink">
        <div aria-hidden className="mx-auto h-1 w-9 rounded-full bg-m-line" />
        <h2 id={id} className="mt-5 font-pub-serif text-2xl leading-8">
          {title}
        </h2>
        {description ? <p className="mt-3 text-base leading-snug text-m-body">{description}</p> : null}
        <div className="mt-6 flex flex-col gap-2">{children}</div>
      </div>
    </dialog>
  );
}
