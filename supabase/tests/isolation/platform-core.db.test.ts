import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { Database } from "@/types/database.types";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, DEFINER_TENANT_PARAM_ALLOWED, gapKey, PLATFORM_TABLES } from "./guard";
import { localEnv, restAs, signTenantServiceJwt, type RestResult } from "./rest";

vi.mock("server-only", () => ({}));

// Task 1 de la Fase 6 (migración 0048): planes, auditoría append-only, alertas, acceso de soporte, transición de estado de
// la ONG y purga. Todo es de plataforma: solo service_role.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const TGG = "00000000-0000-4000-8000-000000000001";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";
const NEW_TABLES = ["plans", "platform_audit_log", "platform_alerts", "support_access_settings", "support_access_grants"] as const;
const SAMPLE_ROWS: Record<(typeof NEW_TABLES)[number], object> = {
  plans: { name: "test-intruso" },
  platform_audit_log: { action: "test.intruso" },
  platform_alerts: { kind: "test.intruso", severity: "info" },
  support_access_settings: { tenant_id: A, enabled: true },
  support_access_grants: { tenant_id: A, admin_id: randomUUID(), reason: "x", expires_at: "2999-01-01T00:00:00Z" },
};
/** Tablas con tenant_id que la purga NO borra a propósito: el registro de auditoría y las alertas sobreviven a la ONG. */
const PURGE_KEEPS = ["platform_audit_log", "platform_alerts"];

let db: Client;
let admin: SupabaseClient<Database>;
let seeded: Seeded;
const tmpIds: string[] = [];

const noAccess = (r: RestResult) => r.status === 401 || r.status === 403 || (r.status === 404 && r.rows.length === 0);
const status = (to: string, tenant: string, reason = "motivo de prueba", days?: number) =>
  db.query("select public.set_tenant_status($1, $2, $3, $4)", [tenant, to, reason, days ?? 90]);

async function tmpTenant(st = "provisioning"): Promise<string> {
  const id = randomUUID();
  await db.query("insert into public.tenants (id, slug, name, status) values ($1, $2, 'ONG temporal', $3)", [id, `pc-${id.slice(0, 8)}`, st]);
  tmpIds.push(id);
  return id;
}
const row = async (id: string) => (await db.query("select * from public.tenants where id = $1", [id])).rows[0];

/** El log no deja borrar ni como postgres: se apaga el trigger de la sesión solo para limpiar filas de prueba. */
async function wipeTestLogs() {
  await db.query("begin");
  try {
    await db.query("set local session_replication_role = replica");
    await db.query("delete from public.platform_audit_log where action like 'test.%'");
    await db.query("delete from public.platform_alerts where kind like 'test.%'");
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

afterAll(async () => {
  await wipeTestLogs().catch(() => {});
  if (tmpIds.length) await db?.query("delete from public.tenants where id = any($1::uuid[])", [tmpIds]).catch(() => {});
  await db?.query("delete from public.plans where name like 'test-%'").catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("permisos", () => {
  test("anon, authenticated y tenant_service no acceden a ninguna tabla nueva ni ejecutan las funciones", async () => {
    const clients = {
      authenticated: asUser(seeded, "A", "presidente"),
      anon: restAs(null),
      tenant_service: restAs(signTenantServiceJwt(A)),
    };
    for (const [name, api] of Object.entries(clients)) {
      for (const t of NEW_TABLES) {
        expect(noAccess(await api.select(t)), `${name} select ${t}`).toBe(true);
        expect(noAccess(await api.insert(t, SAMPLE_ROWS[t])), `${name} insert ${t}`).toBe(true);
      }
      expect(noAccess(await api.rpc("set_tenant_status", { p_tenant: B, p_to: "suspended", p_reason: "x" })), `${name} set_tenant_status`).toBe(true);
      expect(noAccess(await api.rpc("purge_tenant_rows", { p_tenant: B })), `${name} purge_tenant_rows`).toBe(true);
    }
    const { rows } = await db.query(
      `select r as role,
        bool_or(has_table_privilege(r, 'public.' || t, 'select,insert,update,delete')) as t,
        has_function_privilege(r, 'public.set_tenant_status(uuid, text, text, integer)', 'execute') as f1,
        has_function_privilege(r, 'public.purge_tenant_rows(uuid)', 'execute') as f2
       from unnest(array['anon', 'authenticated', 'tenant_service', 'service_role']) r, unnest($1::text[]) t group by r order by 1`,
      [[...NEW_TABLES]],
    );
    expect(rows).toEqual([
      { role: "anon", t: false, f1: false, f2: false },
      { role: "authenticated", t: false, f1: false, f2: false },
      { role: "service_role", t: true, f1: true, f2: true },
      { role: "tenant_service", t: false, f1: false, f2: false },
    ]);
    const { rows: rls } = await db.query("select relname from pg_class where oid = any($1::regclass[]) and relrowsecurity and relforcerowsecurity", [NEW_TABLES.map((t) => `public.${t}`)]);
    expect(rls).toHaveLength(NEW_TABLES.length);
  });

  test("las funciones son security definer con search_path fijo; service_role las ejecuta por RPC", async () => {
    const { rows } = await db.query(
      "select proname, prosecdef, proconfig from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_tenant_status', 'purge_tenant_rows')",
    );
    expect(rows).toHaveLength(2);
    for (const f of rows) {
      expect(f.prosecdef).toBe(true);
      expect((f.proconfig as string[]).some((c) => c.startsWith("search_path="))).toBe(true);
    }
    const id = await tmpTenant();
    const r = await admin.rpc("set_tenant_status", { p_tenant: id, p_to: "active", p_reason: "alta" });
    expect(r.error).toBeNull();
    expect((await row(id)).status).toBe("active");
  });

  test("el test de completitud de tablas conoce las tablas nuevas", async () => {
    expect(PLATFORM_TABLES).toEqual(expect.arrayContaining([...NEW_TABLES]));
    expect(DEFINER_TENANT_PARAM_ALLOWED).toEqual(expect.arrayContaining(["set_tenant_status(uuid, text, text, integer)", "purge_tenant_rows(uuid)"]));
    expect((await collectIsolationGaps(db)).map(gapKey).filter((k) => /plans|platform_|support_access|set_tenant_status|purge_tenant_rows|platform-exports/.test(k))).toEqual([]);
  });

  test("el bucket platform-exports existe, es privado y ningún rol de la ONG lo ve", async () => {
    const { rows } = await db.query("select public from storage.buckets where id = 'platform-exports'");
    expect(rows).toEqual([{ public: false }]);
    const { rows: pol } = await db.query("select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and (coalesce(qual, '') || coalesce(with_check, '')) like '%platform-exports%'");
    expect(pol).toEqual([]);
    const oid = randomUUID();
    await db.query("insert into storage.objects (id, bucket_id, name) values ($1, 'platform-exports', $2)", [oid, `${A}/prueba-${oid}.json`]);
    try {
      for (const role of ["authenticated", "tenant_service", "anon"]) {
        await db.query("begin");
        try {
          await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role, tenant_id: A, app_metadata: { tenant_id: A } })]);
          await db.query(`set local role ${role}`);
          const n = await db.query("select count(*)::int n from storage.objects where bucket_id = 'platform-exports'");
          expect(n.rows[0].n, role).toBe(0);
        } finally {
          await db.query("rollback");
        }
      }
    } finally {
      await db.query("begin");
      await db.query("select set_config('storage.allow_delete_query', 'true', true)");
      await db.query("delete from storage.objects where id = $1", [oid]);
      await db.query("commit");
    }
  });
});

describe("plans", () => {
  test("la fila Piloto existe sin topes y TGG la tiene asignada", async () => {
    const { rows } = await db.query("select id, messages_month, nlu_month, hard_block, active from public.plans where name = 'Piloto'");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ messages_month: null, nlu_month: null, hard_block: false, active: true });
    expect((await row(TGG)).plan_id).toBe(rows[0].id);
    await expect(db.query("insert into public.plans (name) values ('Piloto')")).rejects.toThrow(/duplicate|plans_name/);
  });
});

describe("set_tenant_status", () => {
  test("cada transición permitida funciona y fija sus fechas", async () => {
    const id = await tmpTenant("provisioning");
    await status("active", id, "alta");
    let t = await row(id);
    expect(t.status).toBe("active");
    expect(t.status_reason).toBe("alta");
    expect(t.suspended_at).toBeNull();

    await status("suspended", id, "mora");
    t = await row(id);
    expect(t.status).toBe("suspended");
    expect(t.suspended_at).not.toBeNull();
    expect(t.status_reason).toBe("mora");

    await status("active", id, "regularizó");
    t = await row(id);
    expect(t.status).toBe("active");
    expect(t.suspended_at).toBeNull();

    await status("suspended", id);
    await status("cancelled", id, "baja");
    t = await row(id);
    expect(t.status).toBe("cancelled");
    expect(t.cancelled_at).not.toBeNull();
    expect(t.purge_after).not.toBeNull();

    // active -> cancelled también
    const id2 = await tmpTenant("active");
    await status("cancelled", id2, "baja directa");
    expect((await row(id2)).status).toBe("cancelled");
    expect((await row(id2)).updated_at.getTime()).toBeGreaterThanOrEqual((await row(id2)).created_at.getTime());
  });

  test("cancelar fija purge_after = ahora + p_retention_days", async () => {
    const id = await tmpTenant("active");
    await status("cancelled", id, "baja", 30);
    const { rows } = await db.query("select extract(epoch from (purge_after - cancelled_at)) / 86400 as d from public.tenants where id = $1", [id]);
    expect(Number(rows[0].d)).toBeCloseTo(30, 3);
    const id2 = await tmpTenant("active");
    await db.query("select public.set_tenant_status($1, 'cancelled', 'baja')", [id2]);
    expect(Number((await db.query("select extract(epoch from (purge_after - cancelled_at)) / 86400 as d from public.tenants where id = $1", [id2])).rows[0].d)).toBeCloseTo(90, 3);
  });

  test("cancelled -> active|suspended dentro del plazo limpia purge_after", async () => {
    const id = await tmpTenant("active");
    await status("cancelled", id, "baja", 10);
    await status("suspended", id, "reconsideró");
    let t = await row(id);
    expect(t).toMatchObject({ status: "suspended", purge_after: null, cancelled_at: null });
    expect(t.suspended_at).not.toBeNull();
    await status("cancelled", id, "baja otra vez", 10);
    await status("active", id, "volvió");
    t = await row(id);
    expect(t).toMatchObject({ status: "active", purge_after: null, cancelled_at: null, suspended_at: null });
  });

  test("transición inválida (cancelled->provisioning, _platform, etc.) lanza invalid_transition", async () => {
    const id = await tmpTenant("active");
    await status("cancelled", id);
    await expect(status("provisioning", id)).rejects.toThrow(/invalid_transition/);
    const id2 = await tmpTenant("provisioning");
    await expect(status("suspended", id2)).rejects.toThrow(/invalid_transition/);
    await expect(status("cancelled", id2)).rejects.toThrow(/invalid_transition/);
    await expect(status("active", id2 as string)).resolves.toBeDefined();
    await expect(status("active", id2)).rejects.toThrow(/invalid_transition/);
    await expect(status("provisioning", id2)).rejects.toThrow(/invalid_transition/);
    await expect(status("otro", id2)).rejects.toThrow(/invalid_transition/);
    for (const to of ["active", "suspended", "cancelled", "provisioning"]) {
      await expect(status(to, PLATFORM), `_platform -> ${to}`).rejects.toThrow(/invalid_transition/);
    }
    expect((await row(PLATFORM)).status).toBe("active");
    await expect(status("active", randomUUID())).rejects.toThrow(/tenant_not_found/);
    await expect(db.query("select public.set_tenant_status($1, 'cancelled', 'x', -1)", [id2])).rejects.toThrow(/invalid_transition|retention/);
  });

  test("reactivar una cancelada vencida o ya purgada lanza", async () => {
    const id = await tmpTenant("active");
    await status("cancelled", id, "baja", 5);
    await db.query("update public.tenants set purge_after = now() - interval '1 minute' where id = $1", [id]);
    await expect(status("active", id)).rejects.toThrow(/invalid_transition/);
    await expect(status("suspended", id)).rejects.toThrow(/invalid_transition/);
    expect((await row(id)).status).toBe("cancelled");
  });
});

describe("platform_audit_log", () => {
  test("rechaza UPDATE y DELETE incluso como postgres y service_role", async () => {
    const { rows } = await db.query(
      "insert into public.platform_audit_log (actor_id, actor_role, tenant_id, action, reason, meta) values (gen_random_uuid(), 'owner', $1, 'test.audit', 'prueba', '{\"k\":1}') returning id",
      [A],
    );
    const id = rows[0].id;
    await expect(db.query("update public.platform_audit_log set reason = 'x' where id = $1", [id])).rejects.toThrow(/solo agregado/);
    await expect(db.query("delete from public.platform_audit_log where id = $1", [id])).rejects.toThrow(/solo agregado/);
    await expect(db.query("truncate public.platform_audit_log")).rejects.toThrow(/solo agregado/);
    for (const stmt of ["update public.platform_audit_log set reason = 'x' where id = $1", "delete from public.platform_audit_log where id = $1"]) {
      await db.query("begin");
      try {
        await db.query("set local role service_role");
        // service_role ni siquiera tiene el permiso (M4: solo select e insert); el trigger queda como segunda barrera
        await expect(db.query(stmt, [id])).rejects.toThrow(/permission denied/);
      } finally {
        await db.query("rollback");
      }
    }
    const grants = await db.query(
      "select p, has_table_privilege('service_role', 'public.platform_audit_log', p) as ok from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER']) p",
    );
    expect(Object.fromEntries(grants.rows.map((r) => [r.p, r.ok]))).toEqual({ SELECT: true, INSERT: true, UPDATE: false, DELETE: false, TRUNCATE: false, TRIGGER: false });
    await db.query("begin");
    try {
      await db.query("set local role service_role");
      const ins = await db.query("insert into public.platform_audit_log (action) values ('test.service') returning id, at");
      expect(ins.rows[0].at).toBeInstanceOf(Date);
    } finally {
      await db.query("rollback");
    }
    expect((await db.query("select reason from public.platform_audit_log where id = $1", [id])).rows[0].reason).toBe("prueba");
  });

  test("el log sobrevive al borrado de una ONG de prueba (sin FK a tenants)", async () => {
    const id = await tmpTenant("active");
    await db.query("insert into public.platform_audit_log (tenant_id, action) values ($1, 'test.sobrevive')", [id]);
    await db.query("delete from public.tenants where id = $1", [id]);
    tmpIds.splice(tmpIds.indexOf(id), 1);
    expect((await db.query("select count(*)::int n from public.platform_audit_log where tenant_id = $1", [id])).rows[0].n).toBe(1);
    const fk = await db.query(
      "select 1 from pg_constraint where contype = 'f' and conrelid in ('public.platform_audit_log'::regclass, 'public.platform_alerts'::regclass)",
    );
    expect(fk.rowCount).toBe(0);
  });
});

describe("platform_alerts y soporte", () => {
  test("unicidad del dedupe_key abierto; resuelta libera la clave; severity acotada", async () => {
    await db.query("insert into public.platform_alerts (kind, severity, dedupe_key) values ('test.a', 'warning', 'test-dk-1')");
    await expect(db.query("insert into public.platform_alerts (kind, severity, dedupe_key) values ('test.a', 'warning', 'test-dk-1')")).rejects.toThrow(/duplicate|dedupe/);
    await db.query("update public.platform_alerts set resolved_at = now() where dedupe_key = 'test-dk-1'");
    await db.query("insert into public.platform_alerts (kind, severity, dedupe_key) values ('test.a', 'critical', 'test-dk-1')");
    await expect(db.query("insert into public.platform_alerts (kind, severity, dedupe_key) values ('test.a', 'grave', 'test-dk-2')")).rejects.toThrow(/check/);
    expect((await db.query("select count, meta from public.platform_alerts where dedupe_key = 'test-dk-2' or dedupe_key = 'test-dk-1' limit 1")).rows[0]).toMatchObject({ count: 1, meta: {} });
  });

  test("support_access_grants rechaza expires_at > granted_at + 60 min y vencimientos inválidos", async () => {
    const ins = (exp: string) =>
      db.query("insert into public.support_access_grants (tenant_id, admin_id, reason, granted_at, expires_at) values ($1, gen_random_uuid(), 'soporte', now(), now() + $2::interval)", [A, exp]);
    await expect(ins("61 minutes")).rejects.toThrow(/check/);
    await expect(ins("-1 minutes")).rejects.toThrow(/check/);
    await ins("60 minutes");
    await expect(db.query("insert into public.support_access_grants (tenant_id, admin_id, reason, expires_at) values ($1, gen_random_uuid(), '', now() + interval '10 minutes')", [A])).resolves.toBeDefined();
    await db.query("delete from public.support_access_grants where tenant_id = $1", [A]);
  });

  test("support_access_settings es 1 a 1 con la ONG, apagado por defecto, y cae con ella", async () => {
    const id = await tmpTenant("active");
    await db.query("insert into public.support_access_settings (tenant_id) values ($1)", [id]);
    expect((await db.query("select enabled from public.support_access_settings where tenant_id = $1", [id])).rows[0].enabled).toBe(false);
    await db.query("delete from public.tenants where id = $1", [id]);
    tmpIds.splice(tmpIds.indexOf(id), 1);
    expect((await db.query("select count(*)::int n from public.support_access_settings where tenant_id = $1", [id])).rows[0].n).toBe(0);
  });
});

describe("purge_tenant_rows", () => {
  test("lanza si la ONG no está cancelada, no venció, ya fue purgada o es _platform", async () => {
    const act = await tmpTenant("active");
    await expect(db.query("select public.purge_tenant_rows($1)", [act])).rejects.toThrow(/not_purgeable/);
    await status("cancelled", act, "baja", 30);
    await expect(db.query("select public.purge_tenant_rows($1)", [act])).rejects.toThrow(/not_purgeable/);
    await expect(db.query("select public.purge_tenant_rows($1)", [PLATFORM])).rejects.toThrow(/not_purgeable/);
    await expect(db.query("select public.purge_tenant_rows($1)", [randomUUID()])).rejects.toThrow(/tenant_not_found/);
    await db.query("update public.tenants set purge_after = now() - interval '1 second' where id = $1", [act]);
    await db.query("select public.purge_tenant_rows($1)", [act]);
    await expect(db.query("select public.purge_tenant_rows($1)", [act])).rejects.toThrow(/not_purgeable/);
  });

  test("con la ONG A cancelada y vencida borra solo filas de A; B y TGG intactas; incluye un Presidente único", async () => {
    const tenantTables = async () =>
      (
        await db.query<{ table_name: string }>(
          `select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
           where c.table_schema = 'public' and c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE' order by 1`,
        )
      ).rows.map((r) => r.table_name);
    const count = async (tenant: string) => {
      const out: Record<string, number> = {};
      for (const t of await tenantTables()) out[t] = (await db.query(`select count(*)::int n from public.${t} where tenant_id = $1`, [tenant])).rows[0].n;
      return out;
    };
    // datos de plataforma de A y de B para ver que la purga también los toma (solo de A)
    for (const t of [A, B]) {
      await db.query("insert into public.tenant_limits (tenant_id, messages_month) values ($1, 10) on conflict do nothing", [t]);
      await db.query("insert into public.tenant_usage_daily (tenant_id, day, metric, value) values ($1, current_date, 'messages_out', 3) on conflict do nothing", [t]);
      await db.query("insert into public.tenant_integrations (tenant_id, provider) values ($1, 'meta') on conflict do nothing", [t]);
      await db.query("insert into public.support_access_settings (tenant_id, enabled) values ($1, true) on conflict do nothing", [t]);
      await db.query("insert into public.support_access_grants (tenant_id, admin_id, reason, expires_at) values ($1, gen_random_uuid(), 'soporte', now() + interval '30 minutes')", [t]);
      await db.query("insert into public.platform_audit_log (tenant_id, action) values ($1, 'test.purga')", [t]);
    }
    const presidentes = await db.query("select count(*)::int n from public.profiles where tenant_id = $1 and role = 'presidente' and active", [A]);
    expect(presidentes.rows[0].n).toBe(1);
    const finA = await db.query("select count(*)::int n from public.finance_movements where tenant_id = $1", [A]);
    expect(finA.rows[0].n).toBeGreaterThan(0);

    const beforeA = await count(A);
    const beforeB = await count(B);
    const beforeTgg = await count(TGG);
    const tggRow = await row(TGG);
    const bRow = await row(B);
    expect(Object.values(beforeA).reduce((s, n) => s + n, 0)).toBeGreaterThan(20);

    await status("cancelled", A, "baja de prueba", 0);
    const res = await db.query("select public.purge_tenant_rows($1) as r", [A]);
    const counts = res.rows[0].r as Record<string, number>;

    // conteos por tabla = lo que había (las tablas que se conservan no aparecen en el resultado)
    for (const [t, n] of Object.entries(beforeA)) {
      if (PURGE_KEEPS.includes(t)) continue;
      expect(counts[t], `conteo ${t}`).toBe(n);
    }
    const afterA = await count(A);
    for (const [t, n] of Object.entries(afterA)) {
      if (PURGE_KEEPS.includes(t)) expect(n, `${t} se conserva`).toBe(beforeA[t]);
      else expect(n, `${t} quedó vacía`).toBe(0);
    }
    expect(await count(B)).toEqual(beforeB);
    expect(await count(TGG)).toEqual(beforeTgg);
    expect(await row(TGG)).toEqual(tggRow);
    expect(await row(B)).toEqual(bRow);

    const a = await row(A);
    expect(a.status).toBe("cancelled");
    expect(a.purged_at).not.toBeNull();
    expect(a.slug).toBe(TENANTS.A.slug); // la fila queda: el slug sigue reservado
    expect((await db.query("select count(*)::int n from public.platform_audit_log where tenant_id = $1 and action = 'test.purga'", [A])).rows[0].n).toBe(1);
    // el flag de purga no queda activo fuera de la función
    expect((await db.query("select coalesce(current_setting('app.tenant_purge', true), '') as v")).rows[0].v).not.toBe("on");
    await expect(status("active", A)).rejects.toThrow(/invalid_transition/);
  }, T);

  test("completitud: purge_tenant_rows maneja TODAS las tablas con tenant_id (falla si aparece una nueva sin manejar)", async () => {
    const id = await tmpTenant("active");
    await status("cancelled", id, "baja", 0);
    const res = await db.query("select public.purge_tenant_rows($1) as r", [id]);
    const handled = Object.keys(res.rows[0].r as object).filter((k) => k !== "auth_users").sort();
    const { rows } = await db.query<{ table_name: string }>(
      `select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE' order by 1`,
    );
    const expected = rows.map((r) => r.table_name).filter((t) => !PURGE_KEEPS.includes(t));
    expect(handled).toEqual(expected);
    // y las que conserva son las dos declaradas, que además existen con tenant_id
    expect(rows.map((r) => r.table_name)).toEqual(expect.arrayContaining(PURGE_KEEPS));
  });

  test("ultimo_presidente sigue valiendo fuera de la purga: no se puede borrar al único presidente", async () => {
    const id = seeded.users["B:presidente"].id;
    await expect(db.query("delete from public.profiles where id = $1", [id])).rejects.toThrow(/ultimo_presidente/);
    await expect(db.query("delete from public.finance_movements where tenant_id = $1", [B])).rejects.toThrow(/no se editan ni se borran/);
    await db.query("begin");
    try {
      await db.query("select set_config('app.tenant_purge', 'on', true)");
      // un rol de la ONG no puede usar el flag para saltear la inmutabilidad de finanzas
      await db.query("set local role tenant_service");
      await expect(db.query("delete from public.finance_movements where tenant_id = $1", [B])).rejects.toThrow();
    } finally {
      await db.query("rollback");
    }
  });

  test("M1/M2: el flag solo no alcanza; hace falta ONG cancelada y vencida, y service_role queda afuera", async () => {
    const del = (sql: string, args: unknown[]) => db.query(sql, args);
    // postgres + flag, pero B está activa: el trigger de finanzas y el de presidentes igual rechazan
    await db.query("begin");
    try {
      await db.query("select set_config('app.tenant_purge', 'on', true)");
      await db.query("savepoint s1");
      await expect(del("delete from public.finance_movements where tenant_id = $1", [B])).rejects.toThrow(/no se editan ni se borran/);
      await db.query("rollback to savepoint s1");
      await expect(del("delete from public.profiles where id = $1", [seeded.users["B:presidente"].id])).rejects.toThrow(/ultimo_presidente/);
    } finally {
      await db.query("rollback");
    }
    // B cancelada y vencida (en una transacción que se revierte): service_role con el flag sigue sin poder borrar finanzas
    await db.query("begin");
    try {
      await db.query("update public.tenants set status = 'cancelled', purge_after = now() - interval '1 second' where id = $1", [B]);
      await db.query("select set_config('app.tenant_purge', 'on', true)");
      // con el permiso de tabla otorgado, lo único que frena a service_role es la lista de roles del trigger
      await db.query("grant delete on public.finance_movements to service_role");
      await db.query("set local role service_role");
      await expect(del("delete from public.finance_movements where tenant_id = $1", [B])).rejects.toThrow(/no se editan ni se borran/);
    } finally {
      await db.query("rollback");
    }
    // el presidente: el UPDATE (baja/cambio de rol) no usa la salida de la purga aunque el flag y el estado estén
    await db.query("begin");
    try {
      await db.query("update public.tenants set status = 'cancelled', purge_after = now() - interval '1 second' where id = $1", [B]);
      await db.query("select set_config('app.tenant_purge', 'on', true)");
      await expect(del("update public.profiles set active = false where id = $1", [seeded.users["B:presidente"].id])).rejects.toThrow(/ultimo_presidente/);
    } finally {
      await db.query("rollback");
    }
  });

  test("llamar purge_tenant_rows directo sobre una ONG ACTIVA (aun con plazo vencido guardado) lanza not_purgeable", async () => {
    await db.query("begin");
    try {
      await db.query("update public.tenants set purge_after = now() - interval '1 day' where id = $1", [B]);
      await expect(db.query("select public.purge_tenant_rows($1)", [B])).rejects.toThrow(/not_purgeable/);
    } finally {
      await db.query("rollback");
    }
    expect((await db.query("select count(*)::int n from public.profiles where tenant_id = $1", [B])).rows[0].n).toBeGreaterThan(0);
  });

  test("I1: si un administrador de plataforma figura como usuario de la ONG, la purga aborta y no borra nada", async () => {
    const id = await tmpTenant("active");
    const uid = randomUUID();
    const email = `adm-${uid.slice(0, 8)}@isolation.invalid`;
    await db.query("insert into auth.users (id, email, aud, role) values ($1, $2, 'authenticated', 'authenticated')", [uid, email]);
    try {
      await db.query("insert into public.platform_admins (auth_user_id, role) values ($1, 'owner')", [uid]);
      await db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)", [uid, id, email, `alias-${uid}@isolation.invalid`]);
      await status("cancelled", id, "baja", 0);
      await expect(db.query("select public.purge_tenant_rows($1)", [id])).rejects.toThrow(/purge_admin_user/);
      expect((await row(id)).purged_at).toBeNull();
      expect((await db.query("select count(*)::int n from public.tenant_users where tenant_id = $1", [id])).rows[0].n).toBe(1);
      expect((await db.query("select count(*)::int n from auth.users where id = $1", [uid])).rows[0].n).toBe(1);
      expect((await db.query("select count(*)::int n from public.platform_admins where auth_user_id = $1", [uid])).rows[0].n).toBe(1);
    } finally {
      await db.query("delete from public.platform_admins where auth_user_id = $1", [uid]);
      await db.query("delete from auth.users where id = $1", [uid]); // cascada a tenant_users
    }
  });

  test("M3: si quedan filas escritas durante la purga, aborta sin marcar purged_at y se puede reintentar", async () => {
    const id = await tmpTenant("active");
    await db.query("insert into public.support_access_settings (tenant_id, enabled) values ($1, true)", [id]);
    await db.query("insert into public.tenant_limits (tenant_id, messages_month) values ($1, 5)", [id]);
    await db.query(
      `create function public.tmp_late_write() returns trigger language plpgsql as $$ begin
         insert into public.tenant_limits (tenant_id, messages_month) values (old.tenant_id, 9) on conflict do nothing; return old; end $$`,
    );
    await db.query("create trigger tmp_late_write after delete on public.support_access_settings for each row execute function public.tmp_late_write()");
    try {
      await status("cancelled", id, "baja", 0);
      await expect(db.query("select public.purge_tenant_rows($1)", [id])).rejects.toThrow(/purge_incomplete/);
      expect((await row(id)).purged_at).toBeNull();
      // revirtió todo: la fila de soporte sigue ahí
      expect((await db.query("select count(*)::int n from public.support_access_settings where tenant_id = $1", [id])).rows[0].n).toBe(1);
    } finally {
      await db.query("drop trigger tmp_late_write on public.support_access_settings");
      await db.query("drop function public.tmp_late_write()");
    }
    await db.query("select public.purge_tenant_rows($1)", [id]);
    expect((await row(id)).purged_at).not.toBeNull();
  });
});
