import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Las credenciales de Meta viven por ONG en tenant_integrations: nada en src/ las lee del entorno.
const FORBIDDEN = ["process.env.META_", "process.env.WHATSAPP_", "process.env.IG_USER_ID", "process.env.PAGE_ID", "process.env.IG_POLLING"];
const THIS = "no-env.test.ts";
const NAMES = "META_[A-Z0-9_]*|WHATSAPP_[A-Z0-9_]*|IG_USER_ID|PAGE_ID|IG_POLLING[A-Z0-9_]*";
// process.env.META_X, process.env["META_X"] / ['META_X'] y la desestructuración de process.env
const ACCESS = new RegExp(
  `process\\.env\\s*(?:\\.\\s*(?:${NAMES})\\b|\\[\\s*["'\`](?:${NAMES})["'\`]\\s*\\])|(?:const|let|var)\\s*\\{[^}]*\\b(?:${NAMES})\\b[^}]*\\}\\s*=\\s*process\\.env\\b`,
);
export const readsMetaEnv = (text: string) => ACCESS.test(text);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("sin variables de entorno de Meta en src/", () => {
  it("ningún archivo lee credenciales de Meta del entorno", () => {
    const hits: string[] = [];
    for (const f of walk(join(process.cwd(), "src"))) {
      if (f.endsWith(THIS)) continue;
      const text = readFileSync(f, "utf8");
      for (const needle of FORBIDDEN) if (text.includes(needle)) hits.push(`${f}: ${needle}`);
      if (readsMetaEnv(text)) hits.push(`${f}: acceso al entorno de Meta`);
    }
    expect(hits).toEqual([]);
  });
});

describe("detector de lectura del entorno de Meta (controles negativos)", () => {
  it.each([
    "const t = process.env.META_APP_SECRET;",
    'const t = process.env["META_APP_SECRET"];',
    "const t = process.env['WHATSAPP_PHONE_NUMBER_ID'];",
    "const t = process.env[`IG_USER_ID`];",
    "const { META_APP_SECRET } = process.env;",
    "const { A, WHATSAPP_PHONE_NUMBER_ID: x, B } = process.env;",
    "const { PAGE_ID } = process.env",
    "process.env . META_GRAPH_TOKEN",
  ])("detecta: %s", (code) => expect(readsMetaEnv(code)).toBe(true));

  it.each([
    "const t = process.env.NODE_ENV;",
    'const t = process.env["SUPABASE_SERVICE_ROLE_KEY"];',
    "const { NODE_ENV } = process.env;",
    "const { A } = other; // META_APP_SECRET",
    'const META_X = "no es process.env";',
  ])("no marca: %s", (code) => expect(readsMetaEnv(code)).toBe(false));
});
