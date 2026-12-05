import { hexToHsl, hslToHex, isHex, type BrandPalette } from "./palette";

const MAP: Record<keyof BrandPalette, string> = {
  primary: "--color-pub-green-600",
  primaryDark: "--color-pub-green-800",
  tint: "--color-pub-green-100",
  accent: "--color-pub-lime",
  night: "--color-pub-night",
  onNight: "--color-pub-on-night",
  onNightDim: "--color-pub-on-night-dim",
  line: "--color-pub-line",
  mist: "--color-pub-mist",
  ink: "--color-pub-ink",
  muted: "--color-pub-muted",
};

function mix50(a: string, b: string): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const m = (i: number) => Math.round((ch(a, i) + ch(b, i)) / 2).toString(16).padStart(2, "0");
  return `#${m(1)}${m(3)}${m(5)}`;
}

/** Aclara `hex` sumando `pct` puntos a la L de HSL (tope 100). */
function lighten(hex: string, pct: number): string {
  const c = hexToHsl(hex);
  return hslToHex({ ...c, l: Math.min(100, c.l + pct) });
}

/** Variables CSS de la paleta (11 directas + 3 derivadas). Lanza si algún color no es hex válido. */
export function brandCssVars(p: BrandPalette): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(MAP) as Array<keyof BrandPalette>) {
    const v = p[key];
    if (!isHex(v)) throw new Error(`Color inválido en la paleta: ${key}`);
    out[MAP[key]] = v.toLowerCase();
  }
  out["--color-pub-green-700"] = mix50(out["--color-pub-green-600"], out["--color-pub-green-800"]);
  out["--color-pub-night-2"] = lighten(out["--color-pub-night"], 6);
  out["--color-pub-line-dark"] = lighten(out["--color-pub-night"], 18);
  return out;
}

/** `:root{--color-pub-…:#rrggbb;…}`. Solo emite valores que pasaron isHex: nunca texto libre. */
export function brandStyleCss(p: BrandPalette): string {
  const vars = brandCssVars(p);
  const body = Object.entries(vars)
    .map(([k, v]) => {
      if (!isHex(v) || !/^--color-pub-[a-z0-9-]+$/.test(k)) throw new Error("Variable CSS inválida");
      return `${k}:${v};`;
    })
    .join("");
  return `:root{${body}}`;
}
