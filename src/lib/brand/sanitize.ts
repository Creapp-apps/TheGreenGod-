// Módulo puro (apto para cliente y servidor): lo usan metadata.ts y ong-fill.ts.

// Puntos de código no admitidos en <title>/og, en rangos [desde, hasta]: control (C0, DEL, C1), guion blando,
// marcas y overrides bidi, ancho cero, separadores de línea/párrafo, BOM y rellenos invisibles (Hangul, braille en blanco).
const UNSAFE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x001f], [0x007f, 0x009f], [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160],
  [0x17b4, 0x17b5], [0x180e, 0x180e], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0x2800, 0x2800],
  [0x3164, 0x3164], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff9, 0xfffb],
];

const isUnsafe = (cp: number) => UNSAFE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);

/** Texto seguro para metadata: sin caracteres de control ni bidi, espacios colapsados, largo acotado. */
export function sanitizeMetaText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const clean = Array.from(value, (ch) => (isUnsafe(ch.codePointAt(0)!) ? " " : ch)).join("").replace(/\s+/g, " ").trim();
  return Array.from(clean).slice(0, max).join("").trim();
}

/**
 * Quita (sin reemplazar por espacio) los caracteres de control, bidi y de ancho cero de un texto que la ONG guarda
 * (nombre visible, tagline): un nombre con un override bidi no puede invertir el texto que lo rodea ni colarse en un <title>.
 * No colapsa espacios ni recorta el largo: eso lo hace quien guarda.
 */
export function stripControlAndBidi(s: string): string {
  if (typeof s !== "string") return "";
  return Array.from(s, (ch) => (isUnsafe(ch.codePointAt(0)!) ? "" : ch)).join("");
}
