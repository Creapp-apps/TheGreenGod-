"use client";

import { useState } from "react";

export const MIN_YEAR = 1900;

const inRange = (n: number, max: number) => Number.isInteger(n) && n >= MIN_YEAR && n <= max;

/** Lo escrito → solo dígitos (hasta 4) y, si ya es un año completo dentro de rango, ese año. */
export function parseYearText(raw: string, max: number): { text: string; year: number | null } {
  const text = raw.replace(/\D/g, "").slice(0, 4);
  return { text, year: text.length === 4 && inRange(Number(text), max) ? Number(text) : null };
}

/** Año al apretar ↑/↓ partiendo de lo escrito (o del año visible si no es válido), acotado al rango. */
export function stepYear(text: string, current: number, dir: 1 | -1, max: number): number {
  const base = inRange(Number(text), max) ? Number(text) : current;
  return Math.min(max, Math.max(MIN_YEAR, base + dir));
}

/**
 * Año editable a mano para los calendarios: se escribe (4 dígitos) y el calendario salta ahí al instante, o se ajusta con
 * ↑/↓. Con un valor fuera de rango, al salir del campo vuelve al año que se estaba viendo. Se remonta con `key={year}`
 * cuando el año cambia por otro lado (las flechas del calendario).
 */
export function YearInput({ year, onCommit, max = 2100, className, "aria-label": ariaLabel = "Año" }: { year: number; onCommit: (y: number) => void; max?: number; className?: string; "aria-label"?: string }) {
  const [text, setText] = useState(String(year));
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={4}
      aria-label={ariaLabel}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const { text: t, year: y } = parseYearText(e.target.value, max);
        setText(t);
        if (y !== null) onCommit(y);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const n = stepYear(text, year, e.key === "ArrowUp" ? 1 : -1, max);
        setText(String(n));
        onCommit(n);
      }}
      onBlur={() => setText(String(year))}
      className={className}
    />
  );
}
