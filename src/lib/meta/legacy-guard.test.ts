import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// LEGACY_INTEGRATION_TENANT_ID (la ONG n.º 1, dueña de las credenciales previas a MiONG) solo debe vivir en la
// cuña legada del webhook. Excepciones, cada una con su motivo:
const ALLOWED = new Set([
  "src/app/api/webhooks/meta/route.ts", // la cuña legada: la URL sin clave que Meta ya tiene cargada
  "src/lib/tenant/constants.ts", // definición de la constante
  "src/lib/platform/tenants.ts", // SITE_URL del entorno vale solo para la ONG heredada (enlaces del bot)
  "src/app/api/cron/inactividad/route.ts", // cron sin Host ni sesión: opera solo la ONG legada hasta que los crons sean por ONG
  "src/app/api/cron/instagram-sync/route.ts", // ídem: sondeo de Instagram solo de la ONG legada hasta que sea por ONG
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("LEGACY_INTEGRATION_TENANT_ID", () => {
  it("fuera de tests, solo aparece en los archivos permitidos", () => {
    const root = process.cwd();
    const hits = walk(join(root, "src"))
      .map((f) => relative(root, f))
      .filter((f) => readFileSync(join(root, f), "utf8").includes("LEGACY_INTEGRATION_TENANT_ID") && !ALLOWED.has(f));
    expect(hits).toEqual([]);
  });
});
