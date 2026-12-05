/**
 * Paleta de marca por ONG: contraste WCAG 2.x, corrección automática y
 * derivación desde un color. Lógica pura, sin dependencias.
 */

export type PaletteKey =
  | "primary"
  | "primaryDark"
  | "tint"
  | "accent"
  | "night"
  | "onNight"
  | "onNightDim"
  | "line"
  | "mist"
  | "ink"
  | "muted";

export type BrandPalette = Record<PaletteKey, string>;

export type PaletteIssue = {
  pair: "onNight/night" | "white/primary" | "accent/night";
  ratio: number;
  min: 4.5;
};

const MIN_RATIO = 4.5 as const;
const HEX_RE = /^#[0-9a-f]{6}$/i;

export function isHex(s: string): boolean {
  return typeof s === "string" && HEX_RE.test(s);
}

function assertHex(s: string): void {
  if (!isHex(s)) throw new Error(`Color inválido: ${String(s)}`);
}

function toRgb(hex: string): [number, number, number] {
  assertHex(hex);
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razón de contraste WCAG 2.x (1 a 21). Lanza si algún color no es hex válido. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

// ---------- HSL ----------

export type Hsl = { h: number; s: number; l: number }; // h 0-360, s/l 0-100

export function hexToHsl(hex: string): Hsl {
  const [r8, g8, b8] = toRgb(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: s * 100, l: l * 100 };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const lig = Math.min(100, Math.max(0, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) =>
    lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

function normalize(hex: string): string {
  return hex.toLowerCase();
}

// ---------- validación y corrección ----------

const WHITE = "#ffffff";

/**
 * Contraste del texto sobre `primary`. Hoy los componentes dibujan SIEMPRE texto blanco sobre primary (text-white), así que
 * se evalúa solo contra blanco. Aceptar primarios claros (válidos con texto oscuro) queda DEFERIDO hasta que los componentes
 * elijan el color de texto según el primary; recién ahí se puede evaluar contra `ink` también.
 */
export function onPrimaryRatio(primary: string): number {
  return contrastRatio(WHITE, primary);
}

export function validatePalette(p: BrandPalette): PaletteIssue[] {
  const checks: Array<[PaletteIssue["pair"], number]> = [
    ["onNight/night", contrastRatio(p.onNight, p.night)],
    ["white/primary", onPrimaryRatio(p.primary)],
    ["accent/night", contrastRatio(p.accent, p.night)],
  ];
  const issues: PaletteIssue[] = [];
  for (const [pair, ratio] of checks) {
    if (ratio < MIN_RATIO) issues.push({ pair, ratio, min: MIN_RATIO });
  }
  return issues;
}

/**
 * Mueve la luminosidad HSL de `color` en pasos de 1 punto hasta que el
 * contraste contra `against` llegue a 4.5. Prueba primero la dirección
 * indicada y, si no alcanza, la contraria. Si ninguna alcanza, devuelve el
 * mejor intento.
 */
function adjustUntilContrast(
  color: string,
  against: string,
  first: "lighten" | "darken",
): string {
  if (contrastRatio(color, against) >= MIN_RATIO) return normalize(color);
  const base = hexToHsl(color);
  const dirs: Array<"lighten" | "darken"> =
    first === "lighten" ? ["lighten", "darken"] : ["darken", "lighten"];
  let best = normalize(color);
  let bestRatio = contrastRatio(color, against);
  for (const dir of dirs) {
    const step = dir === "lighten" ? 1 : -1;
    for (let l = base.l + step; l >= 0 && l <= 100; l += step) {
      const candidate = hslToHex({ ...base, l });
      const ratio = contrastRatio(candidate, against);
      if (ratio > bestRatio) {
        best = candidate;
        bestRatio = ratio;
      }
      if (ratio >= MIN_RATIO) return candidate;
    }
  }
  return best;
}

function directionAgainst(bg: string): "lighten" | "darken" {
  return luminance(bg) < 0.18 ? "lighten" : "darken";
}

/**
 * Corrige los pares que no llegan a 4.5. Ajusta el color de primer plano
 * (onNight y accent contra night) y no toca night. Para primary se evalúa el
 * texto blanco (el que usa la UI): si no llega a 4.5 se oscurece `primary`.
 */
export function fixPalette(p: BrandPalette): BrandPalette {
  const out = { ...p };
  out.onNight = adjustUntilContrast(out.onNight, out.night, directionAgainst(out.night));
  out.accent = adjustUntilContrast(out.accent, out.night, directionAgainst(out.night));
  // Texto blanco fijo (ver onPrimaryRatio): un primary claro se oscurece.
  if (onPrimaryRatio(out.primary) < MIN_RATIO) out.primary = adjustUntilContrast(out.primary, WHITE, "darken");
  return out;
}

// ---------- derivación ----------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Paleta completa a partir de un color (y un acento opcional). Siempre pasa validatePalette. */
export function derivePalette(primary: string, accent?: string): BrandPalette {
  assertHex(primary);
  if (accent !== undefined) assertHex(accent);
  const base = hexToHsl(primary);
  const h = base.h;
  const s = base.s;
  // Un primary gris o negro (s = 0) no tiene matiz: los derivados quedan neutros en vez de teñirse de rojo (h = 0).
  const gray = s === 0;
  const sat = (v: number) => (gray ? 0 : v);

  const accentHex =
    accent !== undefined
      ? normalize(accent)
      : hslToHex({ h: (h + 40) % 360, s: clamp(s, 55, 85), l: 62 });

  const draft: BrandPalette = {
    primary: normalize(primary),
    primaryDark: hslToHex({ h, s, l: clamp(base.l - 18, 8, 30) }),
    tint: hslToHex({ h, s: sat(clamp(s, 20, 45)), l: 92 }),
    accent: accentHex,
    night: hslToHex({ h, s: sat(clamp(s * 0.5, 15, 45)), l: 11 }),
    onNight: hslToHex({ h, s: sat(clamp(s, 10, 30)), l: 94 }),
    onNightDim: hslToHex({ h, s: sat(clamp(s * 0.4, 10, 25)), l: 70 }),
    line: hslToHex({ h, s: sat(clamp(s * 0.4, 10, 22)), l: 87 }),
    mist: hslToHex({ h, s: sat(clamp(s * 0.4, 10, 25)), l: 95 }),
    ink: hslToHex({ h, s: sat(clamp(s * 0.5, 15, 35)), l: 12 }),
    muted: hslToHex({ h, s: sat(clamp(s * 0.25, 8, 18)), l: 32 }),
  };
  return fixPalette(draft);
}
