"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { usePersistentString } from "@/lib/use-persistent";
import { cn } from "@/lib/utils";

export type DialEntry = {
  id: string;
  label: string;
  Icon: LucideIcon;
  /** Contador rojo (cosas sin atender). */
  badge?: number;
  /** Acción principal (ej. "Asociarme"): círculo lima siempre encendido y etiqueta destacada. */
  highlight?: boolean;
} & ({ href: string; action?: never } | { action: () => Promise<void>; href?: never });

// Geometría de la rueda: arco de radio R con centro apenas fuera del borde izquierdo.
const R = 150;
const CX = -30;
const STEP = 24; // grados entre ítems
const SPAN = 72; // más allá de este ángulo, el ítem se desvanece
const ROW = (STEP * Math.PI * R) / 180; // px de arco por ítem (para convertir arrastre en giro)

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
// Redondeo para que servidor y navegador escriban exactamente los mismos números (sin diferencias de coma flotante).
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Rueda selectora: una pestaña pegada al borde izquierdo abre un arco de secciones que flota sobre
 * la pantalla. Se gira arrastrando con el pulgar y se navega tocando un ítem. La misma lista es
 * accesible por teclado y lector de pantalla (cada ítem es un enlace real; al enfocarlo, la rueda
 * gira hasta él).
 *
 * `pulse` es la animación de descubrimiento de la pestaña: "always" late siempre (sitio público),
 * "welcome" late hasta que la persona abre la rueda por primera vez (panel) y "none" no late.
 */
export function DialMenu({
  entries,
  activeId,
  label,
  subtitle,
  pulse = "none",
  tone = "light",
}: {
  entries: DialEntry[];
  /** Entrada de la sección actual (la rueda arranca centrada en ella). */
  activeId?: string;
  label: string;
  subtitle?: string | null;
  pulse?: "always" | "welcome" | "none";
  /** Sobre qué fondo vive la pestaña: "dark" suma un aro lima para que se note. */
  tone?: "light" | "dark";
}) {
  const pathname = usePathname();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = usePersistentString("tgg-dial-seen", "0");
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  const currentIdx = Math.max(0, entries.findIndex((e) => e.id === activeId));
  const Current = entries[currentIdx]?.Icon ?? entries[0].Icon;
  const total = entries.reduce((n, e) => n + (e.badge ?? 0), 0);
  const pulsing = pulse === "always" || (pulse === "welcome" && seen !== "1");

  // Posición de la rueda (índice fraccionario); al arrastrar es continua y al soltar se acomoda.
  const [offset, setOffset] = useState(currentIdx);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; start: number; moved: boolean } | null>(null);
  const moved = useRef(false);
  const last = entries.length - 1;

  const openDial = () => {
    setOffset(currentIdx);
    setOpen(true);
    if (pulse === "welcome" && seen !== "1") setSeen("1");
  };
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowDown") setOffset((o) => clamp(Math.round(o) + 1, 0, last));
      if (e.key === "ArrowUp") setOffset((o) => clamp(Math.round(o) - 1, 0, last));
    };
    document.addEventListener("keydown", onKey);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prev;
    };
  }, [open, close, last]);

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { y: e.clientY, start: offset, moved: false };
    moved.current = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) < 6) return;
    d.moved = true;
    moved.current = true;
    setDragging(true);
    // Arrastrar hacia abajo trae al centro los ítems anteriores.
    setOffset(clamp(d.start - dy / ROW, 0, last));
  };
  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    setOffset((o) => clamp(Math.round(o), 0, last));
  };
  // Un arrastre no debe contar como toque sobre un ítem.
  const swallowClick = (e: React.MouseEvent) => {
    if (moved.current) {
      e.preventDefault();
      e.stopPropagation();
      moved.current = false;
    }
  };
  const onWheel = (e: React.WheelEvent) => setOffset((o) => clamp(Math.round(o) + Math.sign(e.deltaY), 0, last));

  const item = (e: DialEntry, i: number) => {
    const a = (i - offset) * STEP;
    const abs = Math.abs(a);
    const rad = (a * Math.PI) / 180;
    const x = CX + R * Math.cos(rad);
    const y = R * Math.sin(rad);
    const k = clamp(1 - abs / SPAN, 0, 1);
    const centered = abs < STEP / 2;
    const visible = abs <= SPAN;
    const common = cn(
      "group flex items-center gap-3 outline-none",
      !visible && "pointer-events-none",
    );
    const style: React.CSSProperties = {
      transform: `translate(${r2(x - 24)}px, ${r2(y)}px) translateY(-50%) scale(${r2(0.82 + 0.28 * k)})`,
      transformOrigin: "24px 50%",
      opacity: visible ? r2(0.35 + 0.65 * k) : 0,
      transition: dragging ? "none" : "transform 280ms cubic-bezier(.22,1,.36,1), opacity 280ms",
    };
    const circle = (
      <span
        className={cn(
          "relative grid size-12 shrink-0 place-items-center rounded-full border transition-colors group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-pub-lime",
          centered || e.highlight ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-line-dark bg-pub-night-2 text-pub-on-night",
          e.highlight && "shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-pub-lime)_22%,transparent)]",
          e.id === activeId && !centered && !e.highlight && "border-pub-lime/70 text-pub-lime",
        )}
      >
        <e.Icon className="size-5" aria-hidden />
        {(e.badge ?? 0) > 0 && (
          <span className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-semibold leading-5 text-white">
            {(e.badge ?? 0) > 99 ? "99+" : e.badge}
          </span>
        )}
      </span>
    );
    const label = (
      <span className={cn("whitespace-nowrap text-base font-medium text-pub-on-night", e.highlight && "font-semibold text-pub-lime", centered && "text-lg font-semibold")}>{e.label}</span>
    );
    return (
      <li key={e.id} className="absolute left-0 top-0" style={style} aria-hidden={visible ? undefined : true}>
        {e.href ? (
          <Link
            href={e.href}
            tabIndex={open ? 0 : -1}
            aria-current={e.id === activeId ? "page" : undefined}
            onFocus={() => setOffset(i)}
            className={common}
          >
            {circle}
            {label}
          </Link>
        ) : (
          <form action={e.action}>
            <button type="submit" tabIndex={open ? 0 : -1} onFocus={() => setOffset(i)} className={common}>
              {circle}
              {label}
            </button>
          </form>
        )}
      </li>
    );
  };

  return (
    <div data-dial className="md:hidden">
      {/* Pestaña: pegada al borde izquierdo, a la altura del pulgar. */}
      <button
        type="button"
        onClick={openDial}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Abrir menú. Sección actual: ${entries[currentIdx]?.label ?? ""}`}
        className={cn(
          "fixed left-0 top-[50svh] z-40 flex h-14 w-8 -translate-y-1/2 items-center justify-center rounded-r-2xl border border-l-0 border-pub-line-dark bg-pub-night/90 text-pub-on-night shadow-lg shadow-black/25 backdrop-blur-md transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime",
          tone === "dark" && "border-pub-lime/40",
          pulsing && "tgg-dial-pulse",
          open && "pointer-events-none opacity-0",
        )}
      >
        <Current className="size-4" aria-hidden />
        <ChevronRight className="-mr-1 size-3 text-pub-on-night-dim" aria-hidden />
        {total > 0 && <span aria-hidden className="absolute right-1 top-1.5 size-2 rounded-full bg-red-500 ring-2 ring-pub-night" />}
      </button>

      {/* Rueda */}
      <div
        id={menuId}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        inert={!open}
        className={cn(
          "fixed inset-0 z-[90] transition-opacity duration-200 motion-reduce:transition-none",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <div aria-hidden onClick={close} className="absolute inset-0 bg-pub-night/75 backdrop-blur-md" />

        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onClickCapture={swallowClick}
          onWheel={onWheel}
          className="absolute inset-y-0 left-0 w-[340px] max-w-full touch-none select-none"
        >
          {subtitle && (
            <p className="absolute left-4 top-[max(1rem,env(safe-area-inset-top))] max-w-[300px] truncate text-xs text-pub-on-night-dim">{subtitle}</p>
          )}
          <div className="absolute left-0 top-[50svh]">
            {/* Riel del arco y barra de selección */}
            <div
              aria-hidden
              className="absolute rounded-full border border-pub-line-dark/70"
              style={{ width: R * 2, height: R * 2, left: CX - R, top: -R }}
            />
            <div aria-hidden className="absolute -top-7 left-[84px] h-14 w-[250px] rounded-full bg-white/[0.07] ring-1 ring-inset ring-white/10" />
            <ul className={cn("relative transition-transform duration-300 ease-out motion-reduce:transition-none", open ? "translate-x-0 scale-100" : "-translate-x-6 scale-90")} style={{ transformOrigin: "0 0" }}>
              {entries.map(item)}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
