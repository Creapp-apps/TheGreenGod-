import { readFileSync } from "node:fs";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { scanTenantDbUsage } from "@/lib/tenant/usage-scan";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { Fresh, loadSchemaInfo, pkColumn } from "./fresh";
import { PLATFORM_TABLES } from "./guard";
import { restAs, serviceRest, signTenantServiceJwt, type RestResult } from "./rest";

// 0040 (tenant_service con permisos mínimos) y 0041 (sin fallback de ONG única). Spec §6.3 y §12.2.
// Por la API real (PostgREST), con dos ONG activas (A y B): tenant_service puede un comando sobre una tabla si y solo
// si ese comando está en tenant-service-grants.json, que es lo que usa el código (scanTenantDbUsage).

const T = 300_000;
type Op = "select" | "insert" | "update" | "delete";
const GRANTS: Record<string, Op[]> = JSON.parse(readFileSync(new URL("./tenant-service-grants.json", import.meta.url), "utf8"));

let db: Client;
let seeded: Seeded;
let tables: string[];
let views: string[];
const pkOf: Record<string, string> = {};
let fresh: Fresh;

const allowed = (t: string, op: Op) => (GRANTS[t] ?? []).includes(op);
/** Rechazo por falta de privilegio o por RLS (nunca otro error, como un FK o un check). */
const deniedByDb = (r: RestResult) => r.status >= 400 && /permission denied|row-level security/i.test(r.error ?? "");

beforeAll(async () => {
  db = await getDb();
  const { rows } = await db.query<{ relname: string; relkind: string }>(
    "select relname, relkind from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') order by 1",
  );
  tables = rows.filter((r) => r.relkind === "r" && !PLATFORM_TABLES.includes(r.relname)).map((r) => r.relname);
  views = rows.filter((r) => r.relkind === "v").map((r) => r.relname);
  for (const t of tables) pkOf[t] = await pkColumn(db, t);
  seeded = await seedTenants();
  const keyOf = (id: string) => (id === TENANTS.A.id ? "A" : id === TENANTS.B.id ? "B" : "C");
  fresh = new Fresh(db, await loadSchemaInfo(db, tables), (id, t) => seeded.rowIds[keyOf(id)][t]);
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

describe("0040: tenant_service tiene solo lo que usa el código", () => {
  test("la matriz del código es igual a los GRANT y a las políticas de la base (ni de más ni de menos)", async () => {
    const code = scanTenantDbUsage(["src"]);
    const { rows: privs } = await db.query<{ t: string; op: Op }>(`
      select c.relname t, op from pg_class c, unnest(array['select', 'insert', 'update', 'delete']) op
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
        and has_table_privilege('tenant_service', c.oid, op) order by 1, 2`);
    const { rows: pols } = await db.query<{ t: string; op: string; name: string }>(
      "select tablename t, lower(cmd) op, policyname name from pg_policies where schemaname = 'public' and 'tenant_service' = any(roles) order by 1, 2",
    );
    const fromCode = Object.entries(code).flatMap(([t, ops]) => ops.map((op) => `${t}:${op}`)).sort();
    expect(privs.map((r) => `${r.t}:${r.op}`).sort(), "GRANT de tenant_service vs código").toEqual(fromCode);
    expect(pols.map((r) => `${r.t}:${r.op}`).sort(), "políticas de tenant_service vs código").toEqual(fromCode);
    expect(pols.filter((p) => p.name !== `tenant_service_${p.op}`)).toEqual([]);
  }, T);

  test("no queda ninguna política tenant_service_all ni ninguna FOR ALL para tenant_service", async () => {
    const { rows } = await db.query(
      "select schemaname, tablename, policyname from pg_policies where schemaname = 'public' and (policyname = 'tenant_service_all' or ('tenant_service' = any(roles) and cmd = 'ALL'))",
    );
    expect(rows).toEqual([]);
  });

  test("para cada tabla × comando: tenant_service de A y de B puede si y solo si está en el JSON", async () => {
    const fails: string[] = [];
    for (const k of ["A", "B"] as const) {
      const tid = TENANTS[k].id;
      const api = restAs(signTenantServiceJwt(tid, 600));
      for (const t of tables) {
        const pk = pkOf[t];
        const own = seeded.rowIds[k][t];
        const tag = `${k} ${t}`;

        const sel = await api.select(t, `${pk}=eq.${encodeURIComponent(own)}`);
        if (allowed(t, "select") ? sel.rows.length !== 1 : !deniedByDb(sel)) fails.push(`${tag} select: ${sel.status} ${sel.rows.length} ${sel.error ?? ""}`);

        // insert sin RETURNING (como supabase-js sin .select()): lo decide solo el GRANT y el WITH CHECK
        const row = await fresh.row(tid, t);
        const ins = await api.insertMinimal(t, row);
        const landed = (await db.query(`select 1 from public.${t} where ${pk} = $1`, [row[pk]])).rowCount === 1;
        if (t === "tenant_branding") {
          // 1:1 con la ONG (pk tenant_id, 0044): la fila sembrada ya existe. Concedido → 409 por la clave (el WITH CHECK
          // de la RLS se evalúa antes de la unicidad); no concedido → rechazo de la base. Update y delete siguen abajo
          // sobre la fila sembrada (la clave es la ONG).
          const dup = ins.status === 409 && /duplicate key/i.test(ins.error ?? "");
          if (allowed(t, "insert") ? !dup : !deniedByDb(ins)) fails.push(`${tag} insert (1:1): ${ins.status} ${ins.error ?? ""}`);
        } else if (allowed(t, "insert") ? ins.status !== 201 || !landed : !deniedByDb(ins) || landed) fails.push(`${tag} insert: ${ins.status} ${ins.error ?? ""}`);
        if (!landed) {
          // fila propia fresca (como postgres) para probar update y delete sin tocar la sembrada
          const cols = Object.keys(row).map((c) => `"${c}"`).join(", ");
          await db.query(`insert into public.${t} (${cols}) select ${cols} from jsonb_populate_record(null::public.${t}, $1)`, [JSON.stringify(row)]);
        }
        const id = String(row[pk]);
        const before = (await db.query(`select to_jsonb(x) j from public.${t} x where ${pk} = $1`, [id])).rows[0]?.j;

        const up = await api.update(t, `${pk}=eq.${encodeURIComponent(id)}`, { tenant_id: tid });
        const immutable = /no se editan ni se borran/.test(up.error ?? "");
        if (allowed(t, "update")) {
          if (up.rows.length !== 1 && !immutable) fails.push(`${tag} update: ${up.status} ${up.rows.length} ${up.error ?? ""}`);
        } else if (!deniedByDb(up)) fails.push(`${tag} update (no concedido): ${up.status} ${up.rows.length} ${up.error ?? ""}`);

        const del = await api.remove(t, `${pk}=eq.${encodeURIComponent(id)}`);
        const still = (await db.query(`select 1 from public.${t} where ${pk} = $1`, [id])).rowCount === 1;
        if (allowed(t, "delete")) {
          if (still || del.status >= 300) fails.push(`${tag} delete: ${del.status} ${del.error ?? ""}`);
        } else {
          if (!deniedByDb(del) || !still) fails.push(`${tag} delete (no concedido): ${del.status} ${del.error ?? ""}`);
          const after = (await db.query(`select to_jsonb(x) j from public.${t} x where ${pk} = $1`, [id])).rows[0]?.j;
          if (!allowed(t, "update") && JSON.stringify(after) !== JSON.stringify(before)) fails.push(`${tag} la fila cambió sin update concedido`);
        }
        if (still) await fresh.remove(t, [id]);
      }
    }
    expect(fails, `${fails.length} fallas:\n${fails.slice(0, 40).join("\n")}`).toEqual([]);
  }, T);

  test("ejemplos explícitos: DELETE donde solo se inserta o se lee → permiso denegado", async () => {
    const api = restAs(signTenantServiceJwt(TENANTS.A.id, 600));
    expect(GRANTS.case_events).toEqual(["select", "insert"]); // 0043: getCase y listPendingEvents leen eventos
    expect(GRANTS.contacts).not.toContain("delete");
    for (const t of ["case_events", "contacts", "finance_movements"]) {
      const r = await api.remove(t, `${pkOf[t]}=eq.${seeded.rowIds.A[t]}`);
      expect(r.error ?? "", t).toMatch(/permission denied/);
    }
    // tablas sin uso por el código: ni leer
    for (const t of tables.filter((x) => !GRANTS[x])) {
      expect((await api.select(t, "select=tenant_id")).error ?? "", t).toMatch(/permission denied/);
    }
  });

  test("vistas: tenant_service no las lee (getTenantDb no las usa)", async () => {
    expect(views.length).toBeGreaterThan(0);
    const api = restAs(signTenantServiceJwt(TENANTS.A.id, 600));
    for (const v of views) expect((await api.select(v, "select=*")).error ?? "", v).toMatch(/permission denied/);
  });
});

describe("0041: sin fallback de ONG única", () => {
  test("insert como service_role sin tenant_id → error (sin fallback)", async () => {
    const r = await serviceRest().insertMinimal("contacts", { display_name: "sin ONG (0041)" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.error ?? "").toMatch(/tenant_id/);
    const { rows } = await db.query("select count(*)::int n from public.contacts where display_name = 'sin ONG (0041)'");
    expect(rows[0].n).toBe(0);
  });

  test("insert como postgres sin tenant_id → error, incluso con TGG como única ONG viva", async () => {
    await db.query("begin");
    try {
      await db.query("update public.tenants set status = 'cancelled' where id not in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000ff')");
      await expect(db.query("insert into public.contacts (display_name) values ('sin ONG')")).rejects.toThrow(/tenant_id/);
    } finally {
      await db.query("rollback");
    }
  });

  test("tenant_service sin tenant_id en la fila: la toma del default current_tenant_id() (su ONG)", async () => {
    const r = await restAs(signTenantServiceJwt(TENANTS.A.id, 600)).insertMinimal("contacts", { display_name: "default 0041" });
    expect(r.status).toBe(201);
    const { rows } = await db.query("select tenant_id from public.contacts where display_name = 'default 0041'");
    expect(rows.map((x) => x.tenant_id)).toEqual([TENANTS.A.id]);
    await db.query("delete from public.contacts where display_name = 'default 0041'");
  });

  test("sole_active_tenant, tenant_default_fallback y public_read_published_strains ya no existen", async () => {
    const fns = await db.query("select proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('sole_active_tenant', 'tenant_default_fallback')");
    expect(fns.rows).toEqual([]);
    const pol = await db.query("select 1 from pg_policies where policyname = 'public_read_published_strains'");
    expect(pol.rows).toEqual([]);
    const trg = await db.query("select tgname from pg_trigger where not tgisinternal and tgname like '%\\_tenant\\_default'");
    expect(trg.rows).toEqual([]);
  });

  test("los triggers de tenant_id inmutable siguen", async () => {
    const { rows } = await db.query<{ n: number }>("select count(*)::int n from pg_trigger where not tgisinternal and tgname like '%\\_tenant\\_immutable'");
    expect(rows[0].n).toBeGreaterThanOrEqual(tables.length);
  });
});
