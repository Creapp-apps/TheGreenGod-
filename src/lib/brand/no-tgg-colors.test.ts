import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE_PALETTE } from "./defaults";

// Ninguna ONG ve el verde/lima de The Green God: los colores salen de las variables de la marca (--color-pub-*).
// Los hex y rgb de TGG solo pueden estar en los valores por defecto de globals.css (que BrandStyle pisa en cada
// pedido), en defaults.ts y en la ilustración de las guías (una captura del sitio externo de REPROCANN).
const ROOT = process.cwd();
const TGG_HEX = ["2c7554", "b8f24a", "0f2a1e", "174432", "1f5a43", "dcebe2", "8fcf2a", "eaffb0", "16382a", "2c5a42", "eaf4ec", "9fc0ab", "f6faf7"];
const TGG_RGB = [/rgba?\(\s*44\s*,\s*117\s*,\s*84/, /rgba?\(\s*184\s*,\s*242\s*,\s*74/, /rgba?\(\s*23\s*,\s*68\s*,\s*50/, /rgba?\(\s*234\s*,\s*244\s*,\s*236/];
const ALLOWED_FILES = new Set(["src/lib/brand/defaults.ts", "src/components/publico/guias/guide-mock.tsx", "src/lib/tenant/constants.ts"]);
const SKIP_FILE = (rel: string) => /\.test\.[jt]sx?$/.test(rel) || rel === "src/types/database.types.ts" || ALLOWED_FILES.has(rel);

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).split(sep).join("/");
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|css)$/.test(name) && !SKIP_FILE(rel)) out.push(rel);
  }
  return out;
}

/** En globals.css se permiten solo las líneas de valores por defecto `--color-pub-*: #hex;`. */
function stripAllowed(rel: string, text: string): string {
  return rel === "src/app/globals.css" ? text.split("\n").filter((l) => !/^\s*--color-pub-[a-z0-9-]+:\s*#[0-9a-f]{6};/i.test(l)).join("\n") : text;
}

describe("sin colores de TGG fuera de los valores por defecto", () => {
  const files = walk(join(ROOT, "src"), []);
  it("recorre el árbol", () => expect(files.length).toBeGreaterThan(100));
  it("ningún archivo fija un hex o rgb de TGG (salvo los defaults de globals.css)", () => {
    const hits: string[] = [];
    for (const rel of files) {
      const text = stripAllowed(rel, readFileSync(join(ROOT, rel), "utf8"));
      for (const hex of TGG_HEX) if (new RegExp(`#${hex}\\b`, "i").test(text)) hits.push(`${rel}: #${hex}`);
      for (const re of TGG_RGB) if (re.test(text)) hits.push(`${rel}: ${re.source}`);
    }
    expect(hits).toEqual([]);
  });
  it("la paleta base de una ONG sin marca propia no es la de TGG", () => {
    const base = Object.values(BASE_PALETTE).map((c) => c.replace("#", "").toLowerCase());
    expect(base.includes("2c7554")).toBe(false);
  });
});
