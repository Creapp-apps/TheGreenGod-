import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { BASE_PALETTE } from "./defaults";
import { contrastRatio, derivePalette } from "./palette";

// El panel (/admin) pinta texto con neutral-500 y el kit móvil con m-subtle: los dos mezclan `muted` con blanco. Esa mezcla
// tiene que llegar a 4.5:1 sobre los fondos reales (blanco, mist y tint) para la paleta base y para paletas derivadas.
const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
const mixPct = (name: string): number => {
  const m = css.match(new RegExp(`${name}:\\s*color-mix\\(in srgb, var\\(--color-pub-muted\\) (\\d+)%, white\\)`));
  if (!m) throw new Error(`no encontré ${name} en globals.css`);
  return Number(m[1]) / 100;
};
const mix = (a: string, pct: number): string =>
  "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * pct + 255 * (1 - pct)).toString(16).padStart(2, "0")).join("");

describe("contraste de neutral-500 y m-subtle", () => {
  const palettes = { base: BASE_PALETTE, tgg: derivePalette("#2c7554"), rojo: derivePalette("#c0392b"), gris: derivePalette("#777777") };
  for (const name of ["--color-neutral-500", "--color-m-subtle"]) {
    for (const [label, p] of Object.entries(palettes)) {
      test(`${name} sobre el fondo da ≥ 4.5:1 (${label})`, () => {
        const fg = mix(p.muted, mixPct(name));
        for (const bg of ["#ffffff", p.mist, p.tint]) expect(contrastRatio(fg, bg), `${fg} sobre ${bg}`).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
