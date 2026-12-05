import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Las credenciales de Meta viven por ONG en tenant_integrations: nada en src/ las lee del entorno.
const FORBIDDEN = ["process.env.META_", "process.env.WHATSAPP_", "process.env.IG_USER_ID", "process.env.PAGE_ID", "process.env.IG_POLLING"];
// WHATSAPP_CHAT_NUMBER es el número público del enlace wa.me de la landing, no una credencial de Meta.
const PUBLIC_OK = "process.env.WHATSAPP_CHAT_NUMBER";
const THIS = "no-env.test.ts";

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
      const text = readFileSync(f, "utf8").replaceAll(PUBLIC_OK, "");
      for (const needle of FORBIDDEN) if (text.includes(needle)) hits.push(`${f}: ${needle}`);
    }
    expect(hits).toEqual([]);
  });
});
