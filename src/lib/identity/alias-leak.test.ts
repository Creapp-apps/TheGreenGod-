import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

// Spec §7.1 / Fase 2: el alias de Auth nunca llega a una respuesta ni a la UI. El dominio del alias solo puede
// aparecer en alias.ts (que lo define), en los tests y en el mailer (que lo rechaza como destinatario).
// Cualquier otro archivo de src/ que lo nombre (aunque sea en un comentario) hace fallar este test: así un uso
// nuevo del alias pasa por isAlias()/buildAlias() y no por el texto suelto.

const SRC = fileURLToPath(new URL("../../", import.meta.url));
const NEEDLE = "miong.invalid";

const allowed = (rel: string) =>
  rel === join("lib", "identity", "alias.ts") ||
  rel.startsWith(join("lib", "mail") + sep) ||
  /\.test\.tsx?$/.test(rel) ||
  rel.startsWith("scripts" + sep);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|mjs|cjs|json|css|md)$/.test(name)) out.push(p);
  }
  return out;
}

describe("el dominio del alias no aparece fuera de alias.ts, tests y mailer", () => {
  test(`grep de "${NEEDLE}" en src/ fuera de lo permitido: vacío`, () => {
    const hits = walk(SRC)
      .map((p) => relative(SRC, p))
      .filter((rel) => !allowed(rel))
      .filter((rel) => readFileSync(join(SRC, rel), "utf8").includes(NEEDLE));
    expect(hits).toEqual([]);
  });

  test("el propio guard ve alias.ts (no es un falso vacío)", () => {
    expect(readFileSync(join(SRC, "lib", "identity", "alias.ts"), "utf8")).toContain(NEEDLE);
  });
});
