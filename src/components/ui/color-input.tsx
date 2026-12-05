"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCopyToClipboard } from "@/components/ui/use-copy-to-clipboard";

// Adaptación del ColorInput de 21st.dev al panel: sin <style jsx> ni lecturas de document al renderizar,
// paleta neutral/esmeralda del admin, panel con entrada deslizante y campo oculto para formularios.

const HEX6 = /^#[0-9A-F]{6}$/i;
const HEX8 = /^#[0-9A-F]{8}$/i;

/** Colores de partida pensados para una ONG: verdes, tierras y neutros. */
export const DEFAULT_SWATCHES = [
  "#14532d", "#166534", "#15803d", "#16a34a", "#4ade80", "#bbf7d0",
  "#365314", "#4d7c0f", "#84cc16", "#a16207", "#854d0e", "#78350f",
  "#92400e", "#b45309", "#d97706", "#0f766e", "#0e7490", "#1e3a8a",
  "#7f1d1d", "#be123c", "#171717", "#404040", "#737373", "#e5e5e5",
];

export const isHex6 = (s: string) => HEX6.test(s);

/** Normaliza a "#rrggbb" en minúsculas (acepta sin "#", "#rgb" y "#rrggbbaa", ignorando el alfa). Null si no es válido. */
export function normalizeHex(input: string): string | null {
  let s = input.trim().replace(/^#?/, "#");
  if (/^#[0-9a-f]{3}$/i.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  if (HEX8.test(s)) s = s.slice(0, 7);
  return HEX6.test(s) ? s.toLowerCase() : null;
}

/** Opacidad (0 a 100) → "#rrggbb" si es 100, o "#rrggbbaa". */
export function generateFinalColor(hex: string, opacity: number): string {
  const base = normalizeHex(hex) ?? "#000000";
  const o = Math.min(100, Math.max(0, Math.round(opacity)));
  if (o >= 100) return base;
  return `${base}${Math.round((o / 100) * 255).toString(16).padStart(2, "0")}`;
}

/** Separa un valor "#rrggbb" o "#rrggbbaa" en color base y opacidad (0 a 100). */
export function splitColor(value: string): { hex: string; opacity: number } {
  const hex = normalizeHex(value) ?? "#000000";
  const a = HEX8.test(value.trim()) ? parseInt(value.trim().slice(7, 9), 16) : 255;
  return { hex, opacity: Math.round((a / 255) * 100) };
}

export interface ColorInputProps {
  value?: string;
  defaultValue?: string;
  onChange?: (hex: string) => void;
  /** Colores sugeridos; los primeros pueden ser los de la paleta actual de la ONG. */
  swatches?: string[];
  /** Agrega el control de opacidad: con menos de 100 el valor sale como #rrggbbaa. */
  showOpacity?: boolean;
  label?: string;
  disabled?: boolean;
  id?: string;
  /** Si se pasa, se renderiza un input oculto con el valor para que el formulario lo envíe. */
  name?: string;
  className?: string;
  /** Solo para abrir el panel de entrada (pruebas y vistas previas). */
  defaultOpen?: boolean;
}

const PANEL_W = 256;

export function ColorInput({
  value,
  defaultValue = "#166534",
  onChange,
  swatches = DEFAULT_SWATCHES,
  showOpacity = false,
  label = "Color",
  disabled = false,
  id,
  name,
  className,
  defaultOpen = false,
}: ColorInputProps) {
  const reactId = useId();
  const baseId = id ?? reactId;
  const reduce = useReducedMotion();
  const controlled = value !== undefined;
  const [inner, setInner] = useState(defaultValue);
  const current = controlled ? value : inner;
  const { hex, opacity } = splitColor(current);
  const [open, setOpen] = useState(defaultOpen);
  const [draft, setDraft] = useState<string | null>(null); // texto mientras se escribe
  const [shift, setShift] = useState({ x: 0, up: false });
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { copied, copy } = useCopyToClipboard();

  const emit = useCallback(
    (h: string, o: number) => {
      const out = generateFinalColor(h, showOpacity ? o : 100);
      if (!controlled) setInner(out);
      onChange?.(out);
    },
    [controlled, onChange, showOpacity],
  );

  const close = useCallback((refocus = false) => {
    setOpen(false);
    setDraft(null);
    if (refocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open, close]);

  // Mantiene el panel dentro de la pantalla: corre a la izquierda o lo abre hacia arriba si no entra.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const t = triggerRef.current.getBoundingClientRect();
    const h = panelRef.current?.offsetHeight ?? 0;
    const overflowRight = t.left + PANEL_W + 8 - window.innerWidth;
    const x = overflowRight > 0 ? -Math.min(overflowRight, t.left - 8) : 0;
    const up = h > 0 && t.bottom + 8 + h > window.innerHeight && t.top - 8 - h > 0;
    setShift({ x, up });
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      close(true);
    }
  };

  const commitDraft = (text: string) => {
    setDraft(text);
    const n = HEX6.test(text.startsWith("#") ? text : `#${text}`) ? normalizeHex(text) : null;
    if (n) emit(n, opacity);
  };

  const shown = (draft ?? hex).toUpperCase();
  const draftInvalid = draft !== null && normalizeHex(draft) === null;
  const list = Array.from(new Set(swatches.map((s) => normalizeHex(s)).filter((s): s is string => !!s)));
  const panelId = `${baseId}-panel`;
  const slide = reduce ? { opacity: 0 } : { opacity: 0, y: shift.up ? 8 : -8, scale: 0.98 };

  return (
    <div ref={wrapRef} className={cn("relative inline-block", className)} onKeyDown={onKeyDown}>
      {name && <input type="hidden" name={name} value={generateFinalColor(hex, showOpacity ? opacity : 100)} />}
      <button
        ref={triggerRef}
        id={baseId}
        type="button"
        disabled={disabled}
        aria-label={`${label}: ${hex.toUpperCase()}. Abrir selector de color`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        className="block h-9 w-12 shrink-0 cursor-pointer rounded-md border border-neutral-300 bg-white p-0.5 transition-[border-color,box-shadow] hover:border-neutral-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span
          className="block h-full w-full rounded-[4px] ring-1 ring-inset ring-black/10"
          style={{ backgroundColor: generateFinalColor(hex, showOpacity ? opacity : 100) }}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label={`Selector de color: ${label}`}
            data-open="true"
            initial={slide}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={slide}
            transition={{ duration: reduce ? 0.12 : 0.18, ease: "easeOut" }}
            style={{ width: PANEL_W, left: shift.x, transformOrigin: shift.up ? "bottom left" : "top left" }}
            className={cn(
              "absolute z-50 space-y-3 rounded-lg border border-neutral-200 bg-white p-3 shadow-lg",
              shift.up ? "bottom-full mb-2" : "top-full mt-2",
            )}
          >
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className="h-9 w-9 shrink-0 rounded-md ring-1 ring-inset ring-black/10"
                style={{ backgroundColor: generateFinalColor(hex, showOpacity ? opacity : 100) }}
              />
              <input
                type="text"
                aria-label={`${label}: código hexadecimal`}
                aria-invalid={draftInvalid}
                value={shown}
                maxLength={7}
                spellCheck={false}
                autoComplete="off"
                disabled={disabled}
                onChange={(e) => commitDraft(e.target.value.trim())}
                onBlur={() => setDraft(null)}
                className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-white px-2 py-2 font-mono text-sm uppercase outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10 aria-[invalid=true]:border-red-500"
              />
              <button
                type="button"
                onClick={() => copy(hex.toUpperCase())}
                aria-label={copied ? "Código copiado" : "Copiar código"}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              </button>
            </div>

            {showOpacity && (
              <div className="space-y-1">
                <label htmlFor={`${baseId}-opacity`} className="flex justify-between text-xs font-medium text-neutral-600">
                  <span>Opacidad</span>
                  <span>{opacity}%</span>
                </label>
                <input
                  id={`${baseId}-opacity`}
                  type="range"
                  min={0}
                  max={100}
                  value={opacity}
                  disabled={disabled}
                  onChange={(e) => emit(hex, Number(e.target.value))}
                  className="color-range w-full"
                  style={{ "--thumb-color": hex, "--track-color": "#e5e5e5" } as React.CSSProperties}
                />
              </div>
            )}

            <div role="group" aria-label="Colores sugeridos" className="grid grid-cols-6 gap-2">
              {list.map((s) => {
                const selected = s === hex;
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={disabled}
                    aria-label={s.toUpperCase()}
                    aria-pressed={selected}
                    onClick={() => {
                      setDraft(null);
                      emit(s, opacity);
                    }}
                    className="relative grid aspect-square place-items-center rounded-md ring-1 ring-inset ring-black/10 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600"
                    style={{ backgroundColor: s }}
                  >
                    {selected && <Check className="h-3.5 w-3.5 text-white mix-blend-difference" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
