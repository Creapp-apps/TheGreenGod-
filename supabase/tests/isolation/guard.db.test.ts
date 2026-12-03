import { readFileSync, writeFileSync } from "node:fs";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { collectIsolationGaps, gapKey, type Gap } from "./guard";

const PROBE = "public.zz_guard_probe";
let db: Client;

beforeAll(async () => {
  db = await getDb();
});
afterAll(async () => {
  await db.end();
});

async function withProbe(sql: string): Promise<Gap[]> {
  await db.query("begin");
  try {
    await db.query(sql);
    return (await collectIsolationGaps(db)).filter((g) => g.object === PROBE);
  } finally {
    await db.query("rollback");
  }
}

describe("guardia de completitud de aislamiento", () => {
  test("detecta una tabla nueva sin tenant_id ni RLS", async () => {
    const gaps = await withProbe("create table public.zz_guard_probe (id uuid)");
    const keys = gaps.map(gapKey);
    expect(keys).toContain(`no_tenant_id:${PROBE}`);
    expect(keys).toContain(`rls_not_enabled:${PROBE}`);
    expect(keys).toContain(`no_isolation_policy:${PROBE}`);
  });

  test("detecta una política permisiva abierta", async () => {
    const gaps = await withProbe(`
      create table public.zz_guard_probe (id uuid, tenant_id uuid);
      alter table public.zz_guard_probe enable row level security;
      create policy abierta on public.zz_guard_probe for select to authenticated using (true);`);
    expect(gaps.map(gapKey)).toContain(`permissive_open_policy:${PROBE}`);
  });

  test("detecta RLS activada pero no forzada", async () => {
    const gaps = await withProbe(`
      create table public.zz_guard_probe (id uuid, tenant_id uuid);
      alter table public.zz_guard_probe enable row level security;`);
    expect(gaps.map(gapKey)).toContain(`rls_not_forced:${PROBE}`);
  });

  test("no reporta una tabla correctamente aislada", async () => {
    const gaps = await withProbe(`
      create table public.zz_guard_probe (id uuid, tenant_id uuid);
      alter table public.zz_guard_probe enable row level security;
      alter table public.zz_guard_probe force row level security;
      revoke all on public.zz_guard_probe from anon, public;
      create policy tenant_isolation on public.zz_guard_probe as restrictive for all to authenticated
        using (tenant_id = '00000000-0000-0000-0000-000000000000'::uuid)
        with check (tenant_id = '00000000-0000-0000-0000-000000000000'::uuid);`);
    expect(gaps).toEqual([]);
  });

  test("detecta una función security definer sin search_path", async () => {
    await db.query("begin");
    try {
      await db.query("create function public.zz_guard_fn() returns int language sql security definer as $$ select 1 $$");
      const gaps = await collectIsolationGaps(db);
      expect(gaps.map(gapKey)).toContain("definer_no_search_path:public.zz_guard_fn");
    } finally {
      await db.query("rollback");
    }
  });
});

// Línea base: brechas conocidas de aislamiento. Solo puede achicarse a medida que las fases cierran
// tablas. Regenerar (solo para ACHICAR) con: UPDATE_GAPS_BASELINE=1 pnpm test:db
const BASELINE_PATH = new URL("./gaps.baseline.json", import.meta.url);

describe("línea base de brechas", () => {
  test("no aparecen brechas nuevas respecto de la línea base", async () => {
    const current = (await collectIsolationGaps(db)).map(gapKey);
    if (process.env.UPDATE_GAPS_BASELINE === "1") writeFileSync(BASELINE_PATH, JSON.stringify(current, null, 2) + "\n");
    const baseline = new Set<string>(JSON.parse(readFileSync(BASELINE_PATH, "utf8")));
    const nuevas = current.filter((k) => !baseline.has(k));
    expect(nuevas, `Brechas NUEVAS (cerralas o, si es una tabla de plataforma, agregala a PLATFORM_TABLES):\n${nuevas.join("\n")}`).toEqual([]);
  });

  test("la línea base no conserva brechas ya cerradas", async () => {
    const current = new Set((await collectIsolationGaps(db)).map(gapKey));
    const baseline: string[] = JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
    const cerradas = baseline.filter((k) => !current.has(k));
    expect(cerradas, `Brechas ya cerradas: borralas de gaps.baseline.json:\n${cerradas.join("\n")}`).toEqual([]);
  });
});
