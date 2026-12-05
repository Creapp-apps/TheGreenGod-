import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { Database } from "@/types/database.types";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey, PLATFORM_TABLES } from "./guard";
import { localEnv, restAs, signTenantServiceJwt, type RestResult } from "./rest";

vi.mock("server-only", () => ({}));

// Task 4 de la Fase 5 (migración 0047): tenant_usage_daily, tenant_limits y usage_bump (solo service_role).

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
let db: Client;
let admin: SupabaseClient<Database>;
let seeded: Seeded;

const noAccess = (r: RestResult) => r.status === 401 || r.status === 403 || (r.status === 404 && r.rows.length === 0);
const bump = (tenant: string, metric: string, n = 1) => db.query("select * from public.usage_bump($1, $2, $3)", [tenant, metric, n]);

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
  const env = localEnv();
  admin = createClient<Database>(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}, T);

beforeEach(async () => {
  await db.query("delete from public.tenant_usage_daily where tenant_id = any($1::uuid[])", [[A, B]]);
  await db.query("delete from public.tenant_limits where tenant_id = any($1::uuid[])", [[A, B]]);
});

afterAll(async () => {
  await db?.query("delete from public.tenant_usage_daily where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.query("delete from public.tenant_limits where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("usage_bump", () => {
  test("incrementa y devuelve el total del mes; sin fila en tenant_limits no hay tope", async () => {
    const r1 = (await bump(A, "messages_out", 2)).rows[0];
    expect(r1).toEqual({ month_total: "2", month_limit: null, hard_block: false });
    expect((await bump(A, "messages_out")).rows[0].month_total).toBe("3");
  });

  test("es atómico: 20 llamadas concurrentes suman 20", async () => {
    const calls = Array.from({ length: 20 }, () => admin.rpc("usage_bump", { p_tenant: A, p_metric: "nlu_calls", p_n: 1 }));
    const res = await Promise.all(calls);
    expect(res.every((r) => !r.error)).toBe(true);
    const { rows } = await db.query("select value from public.tenant_usage_daily where tenant_id = $1 and metric = 'nlu_calls'", [A]);
    expect(rows.reduce((s, r) => s + Number(r.value), 0)).toBe(20);
  });

  test("el total mensual no mezcla meses ni ONG", async () => {
    await db.query(
      `insert into public.tenant_usage_daily (tenant_id, day, metric, value) values
        ($1, (date_trunc('month', (now() at time zone 'America/Argentina/Buenos_Aires')) - interval '1 day')::date, 'messages_out', 500),
        ($2, (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'messages_out', 700)`,
      [A, B],
    );
    expect((await bump(A, "messages_out", 4)).rows[0].month_total).toBe("4");
    expect((await bump(B, "messages_out", 1)).rows[0].month_total).toBe("701");
  });

  test("devuelve el tope de la métrica y hard_block; messages_in no tiene tope", async () => {
    await db.query("insert into public.tenant_limits (tenant_id, messages_month, nlu_month, hard_block) values ($1, 100, 50, true)", [A]);
    expect((await bump(A, "messages_out")).rows[0]).toEqual({ month_total: "1", month_limit: "100", hard_block: true });
    expect((await bump(A, "nlu_calls")).rows[0]).toEqual({ month_total: "1", month_limit: "50", hard_block: true });
    expect((await bump(A, "messages_in")).rows[0].month_limit).toBeNull();
  });

  test("p_n 0 devuelve los totales sin sumar; null o negativo se rechazan", async () => {
    await bump(A, "messages_out", 3);
    expect((await bump(A, "messages_out", 0)).rows[0].month_total).toBe("3");
    expect((await bump(B, "messages_out", 0)).rows[0].month_total).toBe("0");
    const { rows } = await db.query("select count(*)::int n from public.tenant_usage_daily where tenant_id = $1", [B]);
    expect(rows[0].n).toBe(0);
    await expect(db.query("select * from public.usage_bump($1, 'messages_out', null)", [A])).rejects.toThrow(/inválid/);
    await expect(bump(A, "messages_out", -1)).rejects.toThrow(/inválid/);
    expect((await bump(A, "messages_out", 0)).rows[0].month_total).toBe("3");
  });

  test("métrica inválida o ONG inexistente fallan", async () => {
    await expect(bump(A, "otra")).rejects.toThrow();
    await expect(bump("99999999-9999-4999-8999-999999999999", "messages_out")).rejects.toThrow();
  });
});

describe("permisos", () => {
  test("tenant_service, authenticated y anon no pueden ejecutar usage_bump ni leer las tablas", async () => {
    await bump(A, "messages_out");
    await db.query("insert into public.tenant_limits (tenant_id, messages_month) values ($1, 10)", [A]);
    const clients = {
      authenticated: asUser(seeded, "A", "presidente"),
      anon: restAs(null),
      tenant_service: restAs(signTenantServiceJwt(A)),
    };
    for (const [name, api] of Object.entries(clients)) {
      for (const t of ["tenant_usage_daily", "tenant_limits"]) {
        expect(noAccess(await api.select(t)), `${name} select ${t}`).toBe(true);
        expect(noAccess(await api.insert(t, { tenant_id: A })), `${name} insert ${t}`).toBe(true);
      }
    }
    const { rows } = await db.query(`
      select r as role,
        has_function_privilege(r, 'public.usage_bump(uuid, text, bigint)', 'execute') as fn,
        has_table_privilege(r, 'public.tenant_usage_daily', 'select,insert,update,delete') as t1,
        has_table_privilege(r, 'public.tenant_limits', 'select,insert,update,delete') as t2
      from unnest(array['anon', 'authenticated', 'tenant_service', 'service_role']) r order by 1`);
    expect(rows).toEqual([
      { role: "anon", fn: false, t1: false, t2: false },
      { role: "authenticated", fn: false, t1: false, t2: false },
      { role: "service_role", fn: true, t1: true, t2: true },
      { role: "tenant_service", fn: false, t1: false, t2: false },
    ]);
  });

  test("usage_bump es security definer con search_path fijo; las tablas tienen RLS forzada y la guardia no reporta nada", async () => {
    const f = (await db.query("select prosecdef, proconfig from pg_proc where proname = 'usage_bump' and pronamespace = 'public'::regnamespace")).rows[0];
    expect(f.prosecdef).toBe(true);
    expect((f.proconfig as string[]).some((c) => c.startsWith("search_path="))).toBe(true);
    const { rows } = await db.query("select relname, relrowsecurity, relforcerowsecurity from pg_class where oid = any(array['public.tenant_usage_daily'::regclass, 'public.tenant_limits'::regclass]) order by 1");
    expect(rows.every((r) => r.relrowsecurity && r.relforcerowsecurity)).toBe(true);
    expect(PLATFORM_TABLES).toEqual(expect.arrayContaining(["tenant_usage_daily", "tenant_limits"]));
    expect((await collectIsolationGaps(db)).map(gapKey).filter((k) => /tenant_usage_daily|tenant_limits|usage_bump/.test(k))).toEqual([]);
  });
});
