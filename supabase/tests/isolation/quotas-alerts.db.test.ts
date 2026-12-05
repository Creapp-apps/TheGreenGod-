import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { Database } from "@/types/database.types";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey } from "./guard";
import { localEnv, signTenantServiceJwt, restAs } from "./rest";

vi.mock("server-only", () => ({}));

// Task 1 de la Fase 7 (migraciones 0049 y 0050): cupos (quota_usage), alerta atómica (raise_platform_alert) y saldos de
// finanzas en SQL (finance_account_balances).

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const KIND = "test.quota";

let db: Client;
let admin: SupabaseClient<Database>;
let seeded: Seeded;

const usage = async (t: string) => (await db.query("select * from public.quota_usage($1)", [t])).rows[0] as { staff: string; members: string; storage_bytes: string };
const alerts = async (dedupe?: string) =>
  (await db.query("select * from public.platform_alerts where kind = $1 and ($2::text is null or dedupe_key = $2) order by id", [KIND, dedupe ?? null])).rows;

async function putObject(tenant: string, file: string, size: number, bucket?: string) {
  await db.query(
    "insert into storage.objects (bucket_id, name, metadata) values (coalesce($3, (select id from storage.buckets where id <> 'platform-exports' order by id limit 1)), $1, $2::jsonb)",
    [`${tenant}/${file}`, JSON.stringify({ size }), bucket ?? null],
  );
}

async function wipe() {
  await db.query("begin");
  try {
    await db.query("set local session_replication_role = replica");
    await db.query("delete from public.platform_alerts where kind like 'test.%'");
    await db.query("select set_config('storage.allow_delete_query', 'true', true)");
    await db.query("delete from storage.objects where name like $1 or name like $2", [`${A}/qa-%`, `${B}/qa-%`]);
    await db.query("commit");
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
  const env = localEnv();
  admin = createClient<Database>(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}, T);

beforeEach(wipe, T);

afterAll(async () => {
  await wipe().catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("quota_usage", () => {
  test("cuenta solo la ONG pedida", async () => {
    await putObject(A, "qa-1.bin", 1000);
    await putObject(A, "qa-2.bin", 234);
    await putObject(B, "qa-1.bin", 999_999);
    const [ua, ub] = [await usage(A), await usage(B)];
    const exp = async (t: string) =>
      (
        await db.query(
          `select (select count(*) from public.profiles where tenant_id = $1 and active and role <> 'paciente') as staff,
                  (select count(*) from public.members where tenant_id = $1 and status = 'activo') as members`,
          [t],
        )
      ).rows[0];
    expect({ staff: ua.staff, members: ua.members }).toEqual(await exp(A));
    expect({ staff: ub.staff, members: ub.members }).toEqual(await exp(B));
    expect(Number(ua.staff)).toBeGreaterThan(0);
    expect(Number(ua.members)).toBeGreaterThan(0);
    const base = (await db.query("select coalesce(sum((metadata->>'size')::bigint),0) as s from storage.objects where bucket_id <> 'platform-exports' and name like $1 and name not like $2", [`${A}/%`, `${A}/qa-%`])).rows[0].s;
    expect(Number(ua.storage_bytes)).toBe(Number(base) + 1234);
    expect(Number(ub.storage_bytes)).toBeGreaterThanOrEqual(999_999);
    expect(Number(ub.storage_bytes)).not.toBe(Number(ua.storage_bytes));
    // las exportaciones de plataforma no cuentan para el cupo
    await putObject(A, "qa-export.zip", 5_000_000, "platform-exports");
    expect((await usage(A)).storage_bytes).toBe(ua.storage_bytes);
    // una ONG sin nada devuelve ceros, no los números de otra
    expect(await usage(randomUUID())).toEqual({ staff: "0", members: "0", storage_bytes: "0" });
  }, T);

  test("ignora profiles inactivos y rol paciente", async () => {
    const before = Number((await usage(A)).staff);
    const med = seeded.users["A:medico"].id;
    await db.query("update public.profiles set active = false where id = $1", [med]);
    try {
      expect(Number((await usage(A)).staff)).toBe(before - 1);
    } finally {
      await db.query("update public.profiles set active = true where id = $1", [med]);
    }
    expect(Number((await usage(A)).staff)).toBe(before);
    const total = Number((await db.query("select count(*) from public.profiles where tenant_id = $1 and active", [A])).rows[0].count);
    const pacientes = Number((await db.query("select count(*) from public.profiles where tenant_id = $1 and active and role = 'paciente'", [A])).rows[0].count);
    expect(pacientes).toBeGreaterThan(0);
    expect(before).toBe(total - pacientes);
  }, T);
});

describe("raise_platform_alert", () => {
  test("20 llamadas concurrentes dejan una fila con count 20", async () => {
    const res = await Promise.all(
      Array.from({ length: 20 }, () =>
        admin.rpc("raise_platform_alert", { p_kind: KIND, p_severity: "warning", p_tenant: A, p_dedupe: "test:conc", p_meta: { n: 1 } }),
      ),
    );
    expect(res.every((r) => !r.error)).toBe(true);
    const rows = await alerts("test:conc");
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(20);
  }, T);

  test("con dedupe distinto (también de otra ONG) abre fila aparte; resuelta, abre una nueva", async () => {
    const raise = (tenant: string, dedupe: string) =>
      db.query("select public.raise_platform_alert($1, 'info', $2, $3, '{}'::jsonb)", [KIND, tenant, dedupe]);
    await raise(A, "test:x");
    await raise(A, "test:x");
    await raise(A, "test:y");
    await raise(B, "test:z");
    const rows = await alerts();
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.dedupe_key === "test:x")?.count).toBe(2);
    expect(rows.find((r) => r.dedupe_key === "test:z")?.tenant_id).toBe(B);
    await db.query("update public.platform_alerts set resolved_at = now() where kind = $1 and dedupe_key = 'test:x'", [KIND]);
    await raise(A, "test:x");
    expect((await alerts("test:x")).map((r) => r.count).sort()).toEqual([1, 2]);
  }, T);

  test("la severidad sube a critical y no baja", async () => {
    const raise = (sev: string) => db.query("select public.raise_platform_alert($1, $2, $3, 'test:sev2', '{}'::jsonb)", [KIND, sev, A]);
    await raise("warning");
    await raise("critical");
    await raise("info");
    const r = (await alerts("test:sev2"))[0];
    expect([r.severity, r.count]).toEqual(["critical", 3]);
  }, T);

  test("rechaza una severidad inválida", async () => {
    await expect(db.query("select public.raise_platform_alert($1, 'grave', $2, 'test:sev', '{}'::jsonb)", [KIND, A])).rejects.toThrow();
  }, T);
});

describe("permisos y guardia", () => {
  test("ni anon, ni authenticated ni tenant_service ejecutan quota_usage ni raise_platform_alert", async () => {
    const sigs = ["public.quota_usage(uuid)", "public.raise_platform_alert(text,text,uuid,text,jsonb)"];
    for (const r of ["anon", "authenticated", "tenant_service"]) {
      for (const s of sigs) {
        expect((await db.query("select has_function_privilege($1, $2, 'execute') as ok", [r, s])).rows[0].ok, `${r} ${s}`).toBe(false);
      }
    }
    for (const s of sigs) expect((await db.query("select has_function_privilege('service_role', $1, 'execute') as ok", [s])).rows[0].ok).toBe(true);
    const calls: [string, object][] = [
      ["quota_usage", { p_tenant: A }],
      ["raise_platform_alert", { p_kind: KIND, p_severity: "info", p_tenant: A, p_dedupe: "test:no", p_meta: {} }],
    ];
    for (const token of [seeded.users["A:presidente"].token, signTenantServiceJwt(A)]) {
      for (const [fn, args] of calls) {
        const r = await restAs(token).rpc(fn, args);
        expect(r.status === 401 || r.status === 403 || r.status === 404, `${fn} -> ${r.status}`).toBe(true);
      }
    }
    expect(await alerts("test:no")).toHaveLength(0);
  }, T);

  test("son security definer con search_path fijo y la guardia no reporta nada", async () => {
    const { rows } = await db.query(
      "select proname, prosecdef, proconfig from pg_proc where pronamespace = 'public'::regnamespace and proname in ('quota_usage', 'raise_platform_alert')",
    );
    expect(rows).toHaveLength(2);
    for (const f of rows) {
      expect(f.prosecdef).toBe(true);
      expect(f.proconfig.join(",")).toMatch(/search_path/);
    }
    expect((await collectIsolationGaps(db)).map(gapKey).filter((k) => /quota_usage|raise_platform_alert|finance_account_balances/.test(k))).toEqual([]);
  }, T);
});

describe("cupos negativos", () => {
  test("plans y tenant_limits rechazan cupos negativos", async () => {
    for (const col of ["staff_max", "members_max", "storage_mb"]) {
      await expect(db.query(`insert into public.plans (name, ${col}) values ('test-neg-${col}', -1)`)).rejects.toThrow(/check/i);
      await expect(db.query(`insert into public.tenant_limits (tenant_id, ${col}) values ($1, -1)`, [A])).rejects.toThrow(/check/i);
    }
    await db.query("insert into public.plans (name, staff_max, members_max, storage_mb) values ('test-ok', 0, null, 5)");
    await db.query("delete from public.plans where name = 'test-ok'");
  }, T);
});

describe("finance_account_balances (0050)", () => {
  test("de A no incluye cuentas de B y coincide con la suma en JS de antes", async () => {
    const accA = seeded.rowIds.A.finance_accounts;
    const accB = seeded.rowIds.B.finance_accounts;
    const mov = (tenant: string, acc: string, kind: string, amount: string) =>
      db.query(
        "insert into public.finance_movements (tenant_id, account_id, kind, amount, transfer_group_id) values ($1, $2, $3, $4, $5)",
        [tenant, acc, kind, amount, randomUUID()],
      );
    await db.query("update public.finance_accounts set opening_balance = 100.10 where id = $1", [accA]);
    await mov(A, accA, "ingreso", "250.55");
    await mov(A, accA, "egreso", "40.20");
    await mov(A, accA, "ingreso", "0.01");
    await mov(B, accB, "ingreso", "777777.77");

    const r = await asUser(seeded, "A", "tesoreria").rpc("finance_account_balances", {});
    expect(r.status).toBe(200);
    const rows = r.rows as { account_id: string; balance: number | string }[];
    expect(rows.map((x) => x.account_id)).not.toContain(accB);
    const mine = (await db.query("select id from public.finance_accounts where tenant_id = $1", [A])).rows.map((x) => x.id).sort();
    expect(rows.map((x) => x.account_id).sort()).toEqual(mine);

    // la suma en JS que había en src/app/admin/finanzas/actions.ts (balanceOf), con los mismos datos
    const jsBalance = (opening: number, ms: { kind: string; amount: number }[]) => {
      let cents = Math.round(opening * 100);
      for (const m of ms) cents += (m.kind === "ingreso" ? 1 : -1) * Math.round(m.amount * 100);
      return cents / 100;
    };
    for (const id of mine) {
      const acc = (await db.query("select opening_balance from public.finance_accounts where id = $1", [id])).rows[0];
      const ms = (await db.query("select kind, amount from public.finance_movements where account_id = $1", [id])).rows.map((m) => ({ kind: m.kind, amount: Number(m.amount) }));
      expect(Number(rows.find((x) => x.account_id === id)!.balance)).toBeCloseTo(jsBalance(Number(acc.opening_balance), ms), 2);
    }

    // anon no; tenant_service ve solo su ONG
    expect((await restAs(null).rpc("finance_account_balances", {})).status).toBeGreaterThanOrEqual(400);
    const ts = await restAs(signTenantServiceJwt(B)).rpc("finance_account_balances", {});
    expect(ts.status).toBe(200);
    expect((ts.rows as { account_id: string }[]).map((x) => x.account_id)).not.toContain(accA);
  }, T);
});
