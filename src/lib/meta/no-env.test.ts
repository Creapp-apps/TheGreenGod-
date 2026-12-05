import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Las credenciales de Meta viven por ONG en tenant_integrations: nada en src/ las lee del entorno.
const FORBIDDEN = ["process.env.META_", "process.env.WHATSAPP_", "process.env.IG_USER_ID", "process.env.PAGE_ID", "process.env.IG_POLLING"];
const THIS = "no-env.test.ts";
const NAMES = "META_[A-Z0-9_]*|WHATSAPP_[A-Z0-9_]*|IG_USER_ID|PAGE_ID|IG_POLLING[A-Z0-9_]*";
// process.env.META_X, process.env["META_X"], process["env"]["META_X"] y la desestructuración de process.env
const PENV = String.raw`process\s*(?:\.\s*env|\[\s*["'\`]env["'\`]\s*\])`;
const KEY = String.raw`(?:\.\s*(?:${NAMES})\b|\[\s*["'\`](?:${NAMES})["'\`]\s*\])`;
const DIRECT = new RegExp(`${PENV}\\s*${KEY}|(?:const|let|var)\\s*\\{[^}]*\\b(?:${NAMES})\\b[^}]*\\}\\s*=\\s*(?:\\{\\s*\\.\\.\\.\\s*)?${PENV}(?![\\w$])`);
// alias: `const env = ...`, `const env: NodeJS.ProcessEnv = ...`, `(env = ...) =>`, `(a, env = ...) =>`
const ALIAS = new RegExp(`(?:(?:const|let|var)\\s+|[(,]\\s*)([\\w$]+)\\s*(?::\\s*(?:[^=;(),<]|<[^>]*>)+)?=\\s*(?:\\{\\s*\\.\\.\\.\\s*)?${PENV}(?![\\w$.\\[])`, "g");

// Saca comentarios (// y /* */) para que mencionar una variable en un comentario no dispare el detector.
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

export function readsMetaEnv(raw: string): boolean {
  const text = stripComments(raw);
  if (DIRECT.test(text)) return true;
  // alias (o copia con spread): const env = process.env; env.META_X / env["META_X"] / const { META_X } = env
  for (const m of text.matchAll(ALIAS)) {
    const a = m[1].replace(/\$/g, "\\$");
    const viaAlias = new RegExp(`(?<![\\w$.])${a}\\s*${KEY}|\\{[^}]*\\b(?:${NAMES})\\b[^}]*\\}\\s*=\\s*${a}(?![\\w$])`);
    if (viaAlias.test(text)) return true;
  }
  // const { env } = process;  /  const { env: e } = process;  → env (o e) es process.env
  for (const m of text.matchAll(/\{[^}]*\benv\b(?:\s*:\s*([\w$]+))?[^}]*\}\s*=\s*process\b(?![\w$.\[])/g)) {
    const a = (m[1] ?? "env").replace(/\$/g, "\\$");
    const viaAlias = new RegExp(`(?<![\\w$.])${a}\\s*${KEY}|\\{[^}]*\\b(?:${NAMES})\\b[^}]*\\}\\s*=\\s*${a}(?![\\w$])`);
    if (viaAlias.test(text)) return true;
  }
  return false;
}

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
    'const env = process.env;\nconst t = env.META_APP_SECRET;',
    'const e = process.env\nconst t = e["WHATSAPP_CHAT_NUMBER"];',
    "const e = process.env;\nconst { META_X } = e;",
    "const all = { ...process.env, X: 1 };\nconst t = all.META_APP_SECRET;",
    "const { META_X } = { ...process.env };",
    'const t = process["env"]["META_APP_SECRET"];',
    "const t = process.env.WHATSAPP_CHAT_NUMBER;",
    'const env: NodeJS.ProcessEnv = process.env;\nconst t = env.META_APP_SECRET;',
    'const env: Record<string, string | undefined> = process.env;\nconst t = env["WHATSAPP_PHONE_NUMBER_ID"];',
    'const f = (env = process.env) => env.META_GRAPH_TOKEN;',
    'function f(a: number, env: NodeJS.ProcessEnv = process.env) { return env.IG_USER_ID; }',
    'const { env } = process;\nconst t = env.META_APP_SECRET;',
    'const { env: e } = process;\nconst { PAGE_ID } = e;',
  ])("detecta: %s", (code) => expect(readsMetaEnv(code)).toBe(true));

  it.each([
    "const t = process.env.NODE_ENV;",
    'const t = process.env["SUPABASE_SERVICE_ROLE_KEY"];',
    "const { NODE_ENV } = process.env;",
    "const { A } = other; // META_APP_SECRET",
    'const META_X = "no es process.env";',
    "// const t = process.env.META_APP_SECRET;",
    "/* process.env.META_APP_SECRET */ const x = 1;",
    "/**\n * ver process.env.META_X en el runbook\n */",
    'const env = process.env;\nconst t = env.NODE_ENV;',
    'const env: NodeJS.ProcessEnv = process.env;\nconst t = env.NODE_ENV;',
    'const f = (env = process.env) => env.NODE_ENV;',
    'const { env } = process;\nconst t = env.NODE_ENV;',
    'const env0 = { ...process.env };\nprocess.env = { ...env0 };',
    'const u = "https://x.test"; const t = process.env.NODE_ENV;',
  ])("no marca: %s", (code) => expect(readsMetaEnv(code)).toBe(false));
});
