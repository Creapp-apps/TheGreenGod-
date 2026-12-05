import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  CACHE_CLASSIFICATION,
  MODULE_CACHE_ALLOWLIST,
  auditCaches,
  auditSource,
  inventoryCaches,
  tenantCacheKey,
} from "./cache-audit";

describe("auditoría de cachés (§6.5)", () => {
  test("el repo no tiene ningún hallazgo", () => {
    expect(auditCaches(["src"])).toEqual([]);
  });

  test("las listas de clasificación no tienen entradas muertas", () => {
    const keys = new Set(inventoryCaches(["src"]).map((r) => `${r.file}::${r.name}`));
    const dead = [...Object.entries(CACHE_CLASSIFICATION), ...Object.entries(MODULE_CACHE_ALLOWLIST)]
      .filter(([k, v]) => !v.manual && !keys.has(k))
      .map(([k]) => k);
    expect(dead).toEqual([]);
  });

  test("todo uso de React cache() y de estado de módulo está clasificado y justificado", () => {
    for (const r of inventoryCaches(["src"])) {
      expect(r.class, `${r.file}:${r.line} ${r.name}`).not.toBe("sin_clasificar");
      expect(r.why.length, `${r.file}:${r.line} ${r.name}`).toBeGreaterThan(10);
    }
  });

  test.each([
    ["unstable_cache(fn, ['x'])", "unstable_cache_sin_tenant"],
    ["'use cache'; return db()", "use_cache_sin_tenant"],
    ["export async function f() { 'use cache'; return db() }", "use_cache_sin_tenant"],
    ["function f() { cacheTag('catalogo'); }", "use_cache_sin_tenant"],
    ["fetch(u, { cache: 'force-cache' })", "fetch_cache"],
    ["fetch(u, { next: { revalidate: 60 } })", "fetch_cache"],
    ["export const fetchCache = 'force-cache'", "fetch_cache"],
    ["export const revalidate = 300", "isr"],
    ["export const revalidate = false", "isr"],
    ["export const dynamic = 'force-static'", "dynamic_estatico"],
    [
      "import { getLandingMedia } from '@/lib/landing/public-media'; export function generateStaticParams() {}",
      "static_params_con_datos_de_ong",
    ],
    [
      "import { getTenantDb } from '@/lib/tenant/db'; export const generateStaticParams = () => []",
      "static_params_con_datos_de_ong",
    ],
    ["const memo = new Map(); export function f() { memo.get(1) }", "cache_de_modulo"],
    ["let last = null; export function f() { return last }", "cache_de_modulo"],
  ])("detecta %s", (src, rule) => {
    expect(auditSource(src).map((f) => f.rule)).toContain(rule);
  });

  test.each([
    "unstable_cache(fn, tenantCacheKey(id, 'x'))",
    "export async function f(id: string) { 'use cache'; cacheTag(...tenantCacheKey(id, 'c')); return 1 }",
    "fetch(u, { cache: 'no-store' })",
    "fetch(u, { next: { revalidate: 0 } })",
    "export const revalidate = 0",
    "export const dynamic = 'force-dynamic'",
    "export function generateStaticParams() { return [] }",
    "const TABLE = new Map([[1, 2]]); export const f = () => TABLE.get(1)",
    "// unstable_cache(fn, ['x']) en un comentario\nexport const x = 'export const revalidate = 300'",
  ])("no es hallazgo: %s", (src) => {
    expect(auditSource(src)).toEqual([]);
  });

  test("React cache() (por request) no es hallazgo", () => {
    expect(auditSource("import { cache } from 'react'; export const f = cache(async () => 1)")).toEqual([]);
  });

  test("un React cache() sin clasificar sí aparece en el repo (inventario)", () => {
    const dir = fs.mkdtempSync(path.join(process.cwd(), ".cache-audit-"));
    try {
      fs.writeFileSync(path.join(dir, "nuevo.ts"), "import { cache } from 'react'; export const g = cache(async () => 1)");
      expect(auditCaches([dir]).map((f) => f.rule)).toEqual(["sin_clasificar"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("mutación: un unstable_cache sin tenant en el árbol rompe la auditoría", () => {
    const dir = fs.mkdtempSync(path.join(process.cwd(), ".cache-audit-"));
    try {
      fs.writeFileSync(path.join(dir, "malo.ts"), "import { unstable_cache } from 'next/cache';\nexport const g = unstable_cache(async () => 1, ['catalogo']);");
      expect(auditCaches([dir])).toEqual([{ file: expect.stringContaining("malo.ts"), line: 2, rule: "unstable_cache_sin_tenant" }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("tenantCacheKey", () => {
  test("el id de la ONG va primero y dos ONG nunca comparten clave", () => {
    expect(tenantCacheKey("a", "catalogo")).toEqual(["tenant", "a", "catalogo"]);
    expect(tenantCacheKey("a", "x")).not.toEqual(tenantCacheKey("b", "x"));
  });
  test("sin id de ONG lanza", () => {
    expect(() => tenantCacheKey("")).toThrow();
  });
});
