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

  const TABLE = `create table public.zz_guard_probe (id uuid, tenant_id uuid);
      alter table public.zz_guard_probe enable row level security;
      alter table public.zz_guard_probe force row level security;`;
  const ISO_OK = "as restrictive for all to authenticated using (tenant_id is not null) with check (tenant_id is not null)";

  test("una tenant_isolation restrictiva con using(true) no cuenta como aislamiento", async () => {
    const gaps = await withProbe(`${TABLE} create policy tenant_isolation on public.zz_guard_probe as restrictive for all to authenticated using (true) with check (true);`);
    expect(gaps.map(gapKey)).toContain(`no_isolation_policy:${PROBE}`);
  });

  test("una tenant_isolation solo para SELECT no cuenta (escrituras libres)", async () => {
    const gaps = await withProbe(`${TABLE} create policy tenant_isolation on public.zz_guard_probe as restrictive for select to authenticated using (tenant_id is not null);`);
    expect(gaps.map(gapKey)).toContain(`no_isolation_policy:${PROBE}`);
  });

  test("una tenant_isolation que no aplica a authenticated no cuenta", async () => {
    const gaps = await withProbe(`${TABLE} create policy tenant_isolation on public.zz_guard_probe as restrictive for all to service_role using (tenant_id is not null) with check (tenant_id is not null);`);
    expect(gaps.map(gapKey)).toContain(`no_isolation_policy:${PROBE}`);
  });

  test("una tenant_isolation correcta sí cuenta", async () => {
    const gaps = await withProbe(`${TABLE} revoke all on public.zz_guard_probe from anon, public; create policy tenant_isolation on public.zz_guard_probe ${ISO_OK};`);
    expect(gaps).toEqual([]);
  });

  test.each([
    ["using (1=1)", "for select to authenticated using (1=1)"],
    ["using (auth.uid() is not null)", "for select to authenticated using (auth.uid() is not null)"],
    ["update con with check (true)", "for update to authenticated using (tenant_id is not null) with check (true)"],
  ])("detecta política permisiva abierta: %s", async (_n, clause) => {
    const gaps = await withProbe(`${TABLE} create policy abierta on public.zz_guard_probe ${clause};`);
    expect(gaps.map(gapKey)).toContain(`permissive_open_policy:${PROBE}`);
  });

  test("detecta una vista sin security_invoker (saltea la RLS)", async () => {
    const gaps = await withProbe("create view public.zz_guard_probe as select 1 as id");
    expect(gaps.map(gapKey)).toContain(`view_bypasses_rls:${PROBE}`);
  });

  test("acepta una vista con security_invoker", async () => {
    const gaps = await withProbe("create view public.zz_guard_probe with (security_invoker = true) as select 1 as id");
    expect(gaps.map(gapKey)).not.toContain(`view_bypasses_rls:${PROBE}`);
  });

  test("detecta una función definer con parámetro de tenant (p_tenant)", async () => {
    await db.query("begin");
    try {
      await db.query("create function public.zz_guard_fn(p_tenant uuid) returns int language sql security definer set search_path = public as $$ select 1 $$");
      expect((await collectIsolationGaps(db)).map(gapKey)).toContain("definer_takes_tenant_param:public.zz_guard_fn");
    } finally {
      await db.query("rollback");
    }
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

/** Brechas actuales que no están en la línea base (lo mismo que hace fallar el test de abajo). */
async function newGaps(): Promise<string[]> {
  const current = (await collectIsolationGaps(db)).map(gapKey);
  const baseline = new Set<string>(JSON.parse(readFileSync(BASELINE_PATH, "utf8")));
  return current.filter((k) => !baseline.has(k));
}

describe("meta: la guardia se pone roja ante una migración futura incompleta (transacción revertida)", () => {
  async function inTx<X>(sql: string, fn: () => Promise<X>): Promise<X> {
    await db.query("begin");
    try {
      await db.query(sql);
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }

  test("la línea base está vacía: hoy no hay brechas", async () => {
    expect(JSON.parse(readFileSync(BASELINE_PATH, "utf8"))).toEqual([]);
    expect(await newGaps()).toEqual([]);
  });

  test.each([
    ["tabla sin tenant_id ni RLS", "create table public.zz_future (id uuid primary key)", ["no_tenant_id", "rls_not_enabled", "no_isolation_policy"]],
    [
      "tabla con tenant_id y RLS forzada pero solo con política permisiva por rol (sin tenant_isolation restrictiva)",
      `create table public.zz_future (id uuid primary key, tenant_id uuid not null);
       alter table public.zz_future enable row level security; alter table public.zz_future force row level security;
       revoke all on public.zz_future from anon, public;
       create policy por_rol on public.zz_future for select to authenticated using (public.is_staff());`,
      ["no_isolation_policy"],
    ],
    [
      "tabla con tenant_isolation PERMISIVA (no restrictiva)",
      `create table public.zz_future (id uuid primary key, tenant_id uuid not null);
       alter table public.zz_future enable row level security; alter table public.zz_future force row level security;
       revoke all on public.zz_future from anon, public;
       create policy tenant_isolation on public.zz_future as permissive for all to authenticated
         using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()));`,
      ["no_isolation_policy"],
    ],
    [
      "tabla correcta pero con grant a anon",
      `create table public.zz_future (id uuid primary key, tenant_id uuid not null);
       alter table public.zz_future enable row level security; alter table public.zz_future force row level security;
       create policy tenant_isolation on public.zz_future as restrictive for all to authenticated
         using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()));
       grant select on public.zz_future to anon;`,
      ["anon_privilege"],
    ],
    ["vista sin security_invoker sobre una tabla de tenant", "create view public.zz_future as select id, tenant_id from public.contacts", ["view_bypasses_rls"]],
  ])("%s → la comparación con la línea base falla", async (_n, sql, kinds) => {
    const nuevas = await inTx(sql, newGaps);
    for (const k of kinds) expect(nuevas).toContain(`${k}:public.zz_future`);
  });

  test("función nueva con EXECUTE para authenticated fuera de la lista permitida → unexpected_execute", async () => {
    const nuevas = await inTx(
      `create function public.zz_future_fn(p_x int) returns int language sql set search_path = public as $$ select 1 $$;
       grant execute on function public.zz_future_fn(int) to authenticated;`,
      newGaps,
    );
    expect(nuevas).toContain("unexpected_execute:public.zz_future_fn(integer)@authenticated");
  });

  test("EXECUTE nuevo para tenant_service sobre una función existente → unexpected_execute", async () => {
    const nuevas = await inTx("grant execute on function public.is_staff() to tenant_service", newGaps);
    expect(nuevas).toContain("unexpected_execute:public.is_staff()@tenant_service");
  });

  test("quitar un EXECUTE de la lista permitida también se reporta (stale_execute_allowlist)", async () => {
    const nuevas = await inTx("revoke execute on function public.is_staff() from authenticated", newGaps);
    expect(nuevas).toContain("stale_execute_allowlist:public.is_staff()@authenticated");
  });

  // tenant_service contra tenant-service-grants.json (0043): case_events no tiene delete; contacts no tiene delete.
  test.each([
    ["DELETE de más en una tabla donde solo inserta", "grant delete on public.case_events to tenant_service", "unexpected_tenant_service_grant:public.case_events:delete"],
    [
      "política FOR ALL para tenant_service (aunque no haya GRANT nuevo)",
      `create policy tenant_service_all on public.contacts as permissive for all to tenant_service
         using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()))`,
      "unexpected_tenant_service_grant:public.contacts:policy tenant_service_all",
    ],
    ["INSERT en una tabla que el código solo lee (finance_categories)", "grant insert on public.finance_categories to tenant_service", "unexpected_tenant_service_grant:public.finance_categories:insert"],
    ["SELECT en una vista", "grant select on public.supply_stock to tenant_service", "unexpected_tenant_service_grant:public.supply_stock:select"],
    ["TRUNCATE (saltea la RLS)", "grant truncate on public.contacts to tenant_service", "unexpected_tenant_service_grant:public.contacts:truncate/references/trigger"],
    ["quitar un GRANT que el código usa", "revoke insert on public.case_events from tenant_service", "missing_tenant_service_grant:public.case_events:insert"],
    ["borrar la política de un comando que el código usa", "drop policy tenant_service_update on public.contacts", "missing_tenant_service_grant:public.contacts:update"],
  ])("tenant_service: %s → la guardia lo reporta", async (_n, sql, gap) => {
    expect(await inTx(sql, newGaps)).toContain(gap);
  });

  test("tenant_service_update e insert exigen WITH CHECK de ONG", async () => {
    const COND = "tenant_id = (select public.current_tenant_id())";
    // update con USING de ONG pero WITH CHECK (true): permitiría mover una fila propia a otra ONG
    const upd = await inTx(
      `drop policy tenant_service_update on public.contacts;
       create policy tenant_service_update on public.contacts as permissive for update to tenant_service using (${COND}) with check (true);`,
      newGaps,
    );
    expect(upd).toContain("missing_tenant_service_grant:public.contacts:update");
    // update con WITH CHECK de otra cosa que la ONG del token (contiene tenant_id pero no la acota)
    const loose = await inTx(
      `drop policy tenant_service_update on public.contacts;
       create policy tenant_service_update on public.contacts as permissive for update to tenant_service using (${COND}) with check (tenant_id is not null);`,
      newGaps,
    );
    expect(loose).toContain("missing_tenant_service_grant:public.contacts:update");
    // insert con WITH CHECK (true)
    const ins = await inTx(
      `drop policy tenant_service_insert on public.contacts;
       create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service with check (true);`,
      newGaps,
    );
    expect(ins).toContain("missing_tenant_service_grant:public.contacts:insert");
    // control: la política como la escribe el generador no se reporta
    const ok = await inTx(
      `drop policy tenant_service_update on public.contacts;
       create policy tenant_service_update on public.contacts as permissive for update to tenant_service using (${COND}) with check (${COND});`,
      newGaps,
    );
    expect(ok).toEqual([]);
  });

  test("una función nueva sin grants no queda ejecutable por authenticated (default privileges de 0034)", async () => {
    const nuevas = await inTx("create function public.zz_future_fn() returns int language sql set search_path = public as $$ select 1 $$", newGaps);
    expect(nuevas.filter((k) => k.includes("zz_future_fn"))).toEqual([]);
  });

  test("después del rollback la guardia vuelve a verde (no quedó nada)", async () => {
    expect(await newGaps()).toEqual([]);
  });
});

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
