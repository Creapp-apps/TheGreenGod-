"use client";

import { useRef } from "react";
import { Check, X } from "lucide-react";
import { CUIT_SEGMENTS, isValidCuit, joinCuit, splitCuit } from "@/lib/org/settings";
import { cn } from "@/lib/utils";

type Props = {
  /** CUIT como "XX-XXXXXXXX-X" (puede estar incompleto). */
  value: string;
  onChange: (value: string) => void;
  id?: string;
  invalid?: boolean;
  disabled?: boolean;
};

const PLACEHOLDERS = ["30", "12345678", "9"];
const WIDTHS = ["w-9", "w-24", "w-5"];
const LABELS = ["Tipo (2 dígitos)", "Número (8 dígitos)", "Dígito verificador"];

// CUIT segmentado [XX]-[XXXXXXXX]-[X]: solo dígitos, salta solo al siguiente campo,
// acepta pegar el CUIT completo y avisa en vivo si el dígito verificador no cierra.
export function CuitInput({ value, onChange, id, invalid, disabled }: Props) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const parts = splitCuit(value);
  const complete = parts.join("").length === 11;
  const valid = complete && isValidCuit(parts.join(""));

  const focus = (i: number, end = false) => {
    const el = refs.current[i];
    if (!el) return;
    el.focus();
    const pos = end ? el.value.length : 0;
    el.setSelectionRange(pos, pos);
  };

  /** Reparte dígitos desde el segmento `from`, desbordando a los siguientes. */
  function fill(from: number, digits: string) {
    const next = [...parts];
    let rest = digits;
    let lastTouched = from;
    for (let i = from; i < CUIT_SEGMENTS.length && rest.length > 0; i++) {
      next[i] = rest.slice(0, CUIT_SEGMENTS[i]);
      rest = rest.slice(CUIT_SEGMENTS[i]);
      lastTouched = i;
    }
    onChange(joinCuit(next));
    const full = next[lastTouched].length === CUIT_SEGMENTS[lastTouched];
    if (full && lastTouched < CUIT_SEGMENTS.length - 1) focus(lastTouched + 1);
  }

  function handleChange(i: number, raw: string) {
    const digits = raw.replace(/\D/g, "");
    if (digits.length <= CUIT_SEGMENTS[i]) {
      const next = [...parts];
      next[i] = digits;
      onChange(joinCuit(next));
      if (digits.length === CUIT_SEGMENTS[i] && i < CUIT_SEGMENTS.length - 1) focus(i + 1);
    } else {
      // Se escribió de más: el excedente pasa al siguiente segmento.
      fill(i, digits);
    }
  }

  function handlePaste(i: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const digits = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!digits) return;
    e.preventDefault();
    // Un CUIT completo pegado siempre arranca desde el primer segmento.
    fill(digits.length >= 11 ? 0 : i, digits.slice(0, 11));
  }

  function handleKeyDown(i: number, e: React.KeyboardEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    if (e.key === "Backspace" && el.value === "" && i > 0) {
      e.preventDefault();
      focus(i - 1, true);
    } else if (e.key === "ArrowLeft" && el.selectionStart === 0 && el.selectionEnd === 0 && i > 0) {
      e.preventDefault();
      focus(i - 1, true);
    } else if (
      e.key === "ArrowRight" &&
      el.selectionStart === el.value.length &&
      i < CUIT_SEGMENTS.length - 1
    ) {
      e.preventDefault();
      focus(i + 1);
    } else if (e.key === "-" || e.key === " ") {
      // El guion o espacio avanzan de segmento en vez de escribirse.
      e.preventDefault();
      if (el.value && i < CUIT_SEGMENTS.length - 1) focus(i + 1);
    }
  }

  return (
    <div className="space-y-1">
      <div
        role="group"
        aria-label="CUIT"
        className={cn(
          "flex w-fit items-center gap-1 rounded-md border bg-white px-3 py-2 font-mono text-sm tabular-nums transition-[border-color,box-shadow]",
          "hover:border-neutral-400 focus-within:border-neutral-900 focus-within:ring-3 focus-within:ring-neutral-900/10",
          invalid || (complete && !valid) ? "border-red-400" : "border-neutral-300",
          disabled && "opacity-50",
        )}
      >
        {CUIT_SEGMENTS.map((len, i) => (
          <span key={i} className="flex items-center gap-1">
            <input
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={i === 0 ? id : undefined}
              inputMode="numeric"
              autoComplete="off"
              maxLength={len + 12}
              disabled={disabled}
              value={parts[i]}
              placeholder={PLACEHOLDERS[i]}
              aria-label={LABELS[i]}
              aria-invalid={invalid || (complete && !valid) ? true : undefined}
              onChange={(e) => handleChange(i, e.target.value)}
              onPaste={(e) => handlePaste(i, e)}
              onKeyDown={(e) => handleKeyDown(i, e)}
              onFocus={(e) => e.currentTarget.select()}
              className={cn(
                WIDTHS[i],
                "bg-transparent text-center text-neutral-950 outline-none placeholder:text-neutral-300",
              )}
            />
            {i < CUIT_SEGMENTS.length - 1 && (
              <span aria-hidden="true" className="text-neutral-400 select-none">
                -
              </span>
            )}
          </span>
        ))}
      </div>
      <p aria-live="polite" className="min-h-4 text-xs">
        {complete ? (
          valid ? (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Check className="size-3.5" aria-hidden="true" /> CUIT válido
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-red-600">
              <X className="size-3.5" aria-hidden="true" /> El dígito verificador no coincide: revisá el número
            </span>
          )
        ) : (
          <span className="text-neutral-500">Tipo (30 = organización) · número de 8 dígitos · verificador</span>
        )}
      </p>
    </div>
  );
}
