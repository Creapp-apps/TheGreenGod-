import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_LITERAL_PENDING } from "./no-literals.pending";

// Cero literales de una ONG en el código: el nombre y el logo salen de getBranding().
const LITERAL = /the green god|green god|greengod|thegreengod/i;
const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const SKIP_DIR = (rel: string) => rel === "src/lib/tenant/testing";
const SKIP_FILE = (rel: string) => /\.test\.[jt]sx?$/.test(rel) || rel === "src/types/database.types.ts" || rel === "src/lib/brand/no-literals.pending.ts";

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).split(sep).join("/");
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIR(rel)) walk(full, out);
    } else if (/\.(ts|tsx|css)$/.test(name) && !SKIP_FILE(rel)) {
      out.push(rel);
    }
  }
  return out;
}

const offenders = walk(SRC, []).filter((f) => LITERAL.test(readFileSync(join(ROOT, f), "utf8")));

describe("cero literales de marca", () => {
  it("solo los archivos de la lista de pendientes tienen el nombre de una ONG", () => {
    expect(offenders.filter((f) => !NO_LITERAL_PENDING.includes(f))).toEqual([]);
  });

  it("ningún archivo pendiente ya está limpio", () => {
    expect(NO_LITERAL_PENDING.filter((f) => !offenders.includes(f))).toEqual([]);
  });
});
