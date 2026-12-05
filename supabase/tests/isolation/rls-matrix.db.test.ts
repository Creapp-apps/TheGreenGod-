import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { can, type Permission } from "@/lib/auth/permissions";
import { getDb } from "./db";
import { pkColumn } from "./fresh";
import { asUser, cleanupTenants, ROLE_KEYS, seedEmail, seedTenants, TENANTS, type RoleKey, type Seeded, type TenantKey } from "./fixtures";
import { collectIsolationGaps, PLATFORM_TABLES, tenantServiceCan } from "./guard";
import { localEnv, restAs, serviceRest, signJwt, signTenantServiceJwt, type RestResult } from "./rest";

// Matriz de aislamiento (spec §6.2, §12.3) por la API real (GoTrue + PostgREST), migración 0029.
// La lista de tablas sale del catálogo (pg_tables), nunca escrita a mano.

const A = TENANTS.A.id;
const B = TENANTS.B.id;
const C = TENANTS.C.id;

/** Tablas sin política permisiva para `authenticated`: solo las usa el servidor (service_role). El presidente no las ve. */
const SERVER_ONLY_TABLES = ["asociacion_borradores", "clinical_admissions", "clinical_documents", "clinical_evolutions", "clinical_templates", "public_submissions"];

let db: Client;
let seeded: Seeded;
let tables: string[];
const pkOf: Record<string, string> = {};

const T = 240_000;

beforeAll(async () => {
  db = await getDb();
  const { rows } = await db.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' order by 1");
  tables = rows.map((r) => r.tablename).filter((t) => !PLATFORM_TABLES.includes(t));
  for (const t of tables) {
    pkOf[t] = await pkColumn(db, t);
  }
  seeded = await seedTenants();
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

const idOf = (k: TenantKey, t: string) => seeded.rowIds[k][t];
const match = (t: string, id: string) => `${pkOf[t]}=eq.${encodeURIComponent(id)}`;

async function rowJson(t: string, id: string): Promise<Record<string, unknown> | null> {
  const { rows } = await db.query(`select to_jsonb(x) as j from public.${t} x where ${pkOf[t]} = $1`, [id]);
  return rows[0]?.j ?? null;
}

/** Copia de la fila sembrada de una ONG con clave nueva (para intentar insertarla). */
async function cloneRow(k: TenantKey, t: string): Promise<Record<string, unknown>> {
  const row = { ...(await rowJson(t, idOf(k, t))) };
  row[pkOf[t]] = pkOf[t] === "key" ? `probe_${randomUUID()}` : randomUUID();
  return row;
}

type Tid = { tenant_id: string };
const tenantsIn = (r: RestResult) => [...new Set(r.rows.map((x) => (x as { tenant_id?: string }).tenant_id))];
const denied = (r: RestResult) => r.status >= 400 && r.status < 500;
const deniedOrEmpty = (r: RestResult) => denied(r) || (r.status < 300 && r.rows.length === 0);

function report(fails: string[]) {
  expect(fails, fails.slice(0, 40).join("\n")).toEqual([]);
}

/** Corre `fn` para cada tabla × rol en paralelo por tabla y junta las fallas. */
async function eachTableRole(roles: RoleKey[], fn: (t: string, r: RoleKey, fails: string[]) => Promise<void>): Promise<string[]> {
  const fails: string[] = [];
  for (const t of tables) await Promise.all(roles.map((r) => fn(t, r, fails)));
  return fails;
}

describe("catálogo: RLS forzada, tenant_isolation y privilegios", () => {
  test("cada tabla de tenant tiene RLS activada+forzada, tenant_isolation restrictiva y las políticas de tenant_service acotadas", async () => {
    const fails: string[] = [];
    for (const t of tables) {
      const { rows: c } = await db.query("select relrowsecurity r, relforcerowsecurity f from pg_class where oid = $1::regclass", [`public.${t}`]);
      if (!c[0].r || !c[0].f) fails.push(`${t}: RLS r=${c[0].r} f=${c[0].f}`);
      const { rows: p } = await db.query(
        "select policyname, permissive, roles::text[] roles, cmd, qual, with_check from pg_policies where schemaname='public' and tablename=$1 and (policyname = 'tenant_isolation' or 'tenant_service' = any(roles))",
        [t],
      );
      const iso = p.find((x) => x.policyname === "tenant_isolation");
      if (!iso || iso.permissive !== "RESTRICTIVE" || iso.cmd !== "ALL" || iso.roles.join() !== "public" || !/current_tenant_id/.test(iso.qual) || !/current_tenant_id/.test(iso.with_check))
        fails.push(`${t}: tenant_isolation inválida ${JSON.stringify(iso)}`);
      // 0040: una política permisiva por comando que usa el código, acotada a la ONG del token; nunca FOR ALL
      for (const ts of p.filter((x) => x.policyname !== "tenant_isolation")) {
        const cond = ts.cmd === "INSERT" ? ts.with_check : ts.qual;
        if (ts.permissive !== "PERMISSIVE" || ts.roles.join() !== "tenant_service" || ts.cmd === "ALL" || !/current_tenant_id/.test(cond ?? ""))
          fails.push(`${t}: política de tenant_service inválida ${JSON.stringify(ts)}`);
        if (ts.cmd === "UPDATE" && !/current_tenant_id/.test(ts.with_check ?? "")) fails.push(`${t}: ${ts.policyname} sin with check`);
      }
    }
    report(fails);
  });

  test("rol tenant_service: nologin, noinherit, sin bypassrls, otorgado a authenticator, sin dueño de nada", async () => {
    const { rows } = await db.query(
      `select rolcanlogin, rolinherit, rolbypassrls, rolsuper, rolcreaterole, rolcreatedb,
              pg_has_role('authenticator', 'tenant_service', 'member') as via_authenticator
       from pg_roles where rolname = 'tenant_service'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      rolcanlogin: false,
      rolinherit: false,
      rolbypassrls: false,
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      via_authenticator: true,
    });
    const { rows: owned } = await db.query(`
      select (select count(*) from pg_class where relowner = 'tenant_service'::regrole)
           + (select count(*) from pg_proc where proowner = 'tenant_service'::regrole)
           + (select count(*) from pg_namespace where nspowner = 'tenant_service'::regrole) as n`);
    expect(Number(owned[0].n)).toBe(0);
    // tenant_service no es miembro de ningún otro rol (no hereda privilegios)
    const { rows: memberOf } = await db.query("select count(*)::int n from pg_auth_members where member = 'tenant_service'::regrole");
    expect(memberOf[0].n).toBe(0);
  });

  // Desde 0039 (spike F3-S1), tenant_service usa storage.objects con políticas por prefijo de ONG
  // (storage.db.test.ts). Fuera de eso: nada en storage (ni buckets), ni TRUNCATE/REFERENCES/TRIGGER.
  test("tenant_service: sin acceso a tablas de plataforma ni auth; en storage solo CRUD de storage.objects; sin TRUNCATE", async () => {
    const { rows } = await db.query(`
      select
        bool_or(has_table_privilege('tenant_service', format('public.%I', t), 'select,insert,update,delete,truncate,references,trigger')) as platform,
        has_schema_privilege('tenant_service', 'auth', 'usage') as auth_usage,
        has_schema_privilege('tenant_service', 'storage', 'usage') as storage_usage,
        has_table_privilege('tenant_service', 'auth.users', 'select') as auth_users,
        has_table_privilege('tenant_service', 'storage.objects', 'select,insert,update,delete') as storage_objects_crud,
        has_table_privilege('tenant_service', 'storage.objects', 'truncate,references,trigger') as storage_objects_extra,
        has_table_privilege('tenant_service', 'storage.buckets', 'select,insert,update,delete,truncate,references,trigger') as storage_buckets
      from unnest($1::text[]) t`, [PLATFORM_TABLES]);
    expect(rows[0]).toEqual({
      platform: false,
      auth_usage: false,
      storage_usage: true,
      auth_users: false,
      storage_objects_crud: true,
      storage_objects_extra: false,
      storage_buckets: false,
    });
    const { rows: other } = await db.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'storage' and c.relkind in ('r', 'v', 'm', 'p') and c.relname <> 'objects'
        and has_table_privilege('tenant_service', c.oid, 'select,insert,update,delete,truncate,references,trigger')`);
    expect(other, "otras tablas de storage").toEqual([]);
    const { rows: tr } = await db.query(
      "select table_name, grantee from information_schema.role_table_grants where table_schema='public' and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER') and grantee in ('tenant_service','authenticated','anon')",
    );
    expect(tr).toEqual([]);
  });

  test("anon y PUBLIC sin ningún privilegio sobre tablas, secuencias ni funciones de public", async () => {
    const { rows } = await db.query(`
      select 'table:' || table_name as o from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','PUBLIC')
      union all select 'routine:' || routine_name from information_schema.routine_privileges where routine_schema='public' and grantee in ('anon','PUBLIC')
      union all select 'seq:' || c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='S'
          and case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage,select,update') else false end`);
    expect(rows.map((r) => r.o)).toEqual([]);
  });

  test("btree_gist vive en el esquema extensions (fuera de public)", async () => {
    const { rows } = await db.query("select extnamespace::regnamespace::text s from pg_extension where extname = 'btree_gist'");
    expect(rows[0].s).toBe("extensions");
  });

  test("guardia: sin brechas de RLS, aislamiento, políticas abiertas ni privilegios de anon", async () => {
    const kinds = new Set(["no_tenant_id", "rls_not_enabled", "rls_not_forced", "no_isolation_policy", "permissive_open_policy", "anon_privilege"]);
    const gaps = (await collectIsolationGaps(db)).filter((g) => kinds.has(g.kind));
    expect(gaps).toEqual([]);
  });
});

describe("usuarios de A × cada tabla × cada rol", () => {
  test("select: solo filas de A, aun filtrando por B, con or= o por id de B", async () => {
    const fails = await eachTableRole(ROLE_KEYS, async (t, r, fails) => {
      const api = asUser(seeded, "A", r);
      const all = await api.select(t, "select=*");
      if (all.status !== 200 || tenantsIn(all).some((x) => x !== A)) fails.push(`${t}/${r} select: ${all.status} ${tenantsIn(all)}`);
      const eqB = await api.select(t, `tenant_id=eq.${B}`);
      if (eqB.rows.length) fails.push(`${t}/${r} tenant_id=eq.B devolvió ${eqB.rows.length}`);
      const inB = await api.select(t, `tenant_id=in.(${B},${C})`);
      if (inB.rows.length) fails.push(`${t}/${r} tenant_id=in.(B,C) devolvió ${inB.rows.length}`);
      const or = await api.select(t, `or=(tenant_id.eq.${B},tenant_id.eq.${A})`);
      if (tenantsIn(or).some((x) => x !== A)) fails.push(`${t}/${r} or=: ${tenantsIn(or)}`);
      const byId = await api.select(t, match(t, idOf("B", t)));
      if (byId.rows.length) fails.push(`${t}/${r} id de B visible`);
    });
    report(fails);
  }, T);

  test("insert con tenant_id de B: rechazado y sin fila nueva en B", async () => {
    const fails = await eachTableRole(ROLE_KEYS, async (t, r, fails) => {
      const row = await cloneRow("B", t);
      const res = await asUser(seeded, "A", r).insert(t, row);
      const landed = await rowJson(t, String(row[pkOf[t]]));
      if (!denied(res) || landed) fails.push(`${t}/${r} insert en B: ${res.status} landed=${!!landed}`);
    });
    report(fails);
  }, T);

  test("insert sin tenant_id: queda en la ONG del token", async () => {
    // presidente de A inserta un contacto sin tenant_id: queda en A
    const res = await asUser(seeded, "A", "presidente").insert("contacts", { display_name: "Nuevo de A" });
    expect(res.status).toBe(201);
    expect(tenantsIn(res)).toEqual([A]);
  });

  test("update y delete sobre la fila de B: 0 filas y B intacta", async () => {
    const fails = await eachTableRole(ROLE_KEYS, async (t, r, fails) => {
      const id = idOf("B", t);
      const before = await rowJson(t, id);
      const api = asUser(seeded, "A", r);
      const up = await api.update(t, match(t, id), { tenant_id: B });
      const del = await api.remove(t, match(t, id));
      const after = await rowJson(t, id);
      if (up.rows.length || del.rows.length || JSON.stringify(before) !== JSON.stringify(after))
        fails.push(`${t}/${r} update=${up.status}/${up.rows.length} delete=${del.status}/${del.rows.length} intacta=${JSON.stringify(before) === JSON.stringify(after)}`);
    });
    report(fails);
  }, T);

  test("update que mueve una fila propia a B: no tiene efecto", async () => {
    const fails = await eachTableRole(ROLE_KEYS, async (t, r, fails) => {
      const id = idOf("A", t);
      const res = await asUser(seeded, "A", r).update(t, match(t, id), { tenant_id: B });
      const after = await rowJson(t, id);
      if (!deniedOrEmpty(res) || after?.tenant_id !== A) fails.push(`${t}/${r} mover a B: ${res.status} tenant=${String(after?.tenant_id)}`);
    });
    report(fails);
  }, T);

  test("embebidos: no traen filas de B por relación", async () => {
    const api = asUser(seeded, "A", "presidente");
    const emb = await api.select("contacts", "select=id,tenant_id,leads(id,tenant_id),members(id,tenant_id)");
    expect(emb.status).toBe(200);
    // un embebido 1:1 viene como objeto (o null) y uno 1:N como lista
    const list = <X,>(v: X | X[] | null): X[] => (v === null ? [] : Array.isArray(v) ? v : [v]);
    const nested = emb.rows.flatMap((c) => {
      const x = c as { tenant_id: string; leads: Tid | Tid[] | null; members: Tid | Tid[] | null };
      return [x.tenant_id, ...list(x.leads).map((l) => l.tenant_id), ...list(x.members).map((m) => m.tenant_id)];
    });
    expect(nested.length).toBeGreaterThan(0);
    expect([...new Set(nested)]).toEqual([A]);
    const inner = await api.select("leads", `select=id,contacts!inner(id,tenant_id)&contacts.tenant_id=eq.${B}`);
    expect(inner.rows).toEqual([]);
    const byFk = await api.select("leads", `select=id,contacts(id)&contact_id=eq.${idOf("B", "contacts")}`);
    expect(byFk.rows).toEqual([]);
  });

  test("RPC invoker lead_drawer con el lead de B no devuelve datos de B", async () => {
    const res = await asUser(seeded, "A", "presidente").rpc("lead_drawer", { p_lead_id: idOf("B", "leads") });
    const text = JSON.stringify(res.rows);
    expect(text).not.toContain(idOf("B", "leads"));
    expect(text).not.toContain(idOf("B", "contacts"));
    // control: el lead propio sí se ve
    const own = await asUser(seeded, "A", "presidente").rpc("lead_drawer", { p_lead_id: idOf("A", "leads") });
    expect(JSON.stringify(own.rows)).toContain(idOf("A", "leads"));
  });

  test("vistas security_invoker: finance_account_balances y supply_stock solo con filas de A", async () => {
    const api = asUser(seeded, "A", "presidente");
    const bal = await api.select("finance_account_balances", "select=id");
    const stock = await api.select("supply_stock", "select=id");
    expect(bal.status).toBe(200);
    expect(stock.status).toBe(200);
    const ids = (r: RestResult) => r.rows.map((x) => (x as { id: string }).id);
    expect(ids(bal)).toContain(idOf("A", "finance_accounts"));
    expect(ids(bal)).not.toContain(idOf("B", "finance_accounts"));
    expect(ids(stock)).toContain(idOf("A", "supplies"));
    expect(ids(stock)).not.toContain(idOf("B", "supplies"));
    const { rows } = await db.query("select count(*)::int n from public.finance_accounts where id = any($1::uuid[]) and tenant_id <> $2", [ids(bal), A]);
    expect(rows[0].n).toBe(0);
  });
});

describe("ONG suspendida, anónimo y claims falsificados", () => {
  test("usuarios de C (suspendida): nada en ninguna tabla", async () => {
    const fails = await eachTableRole(ROLE_KEYS, async (t, r, fails) => {
      const res = await asUser(seeded, "C", r).select(t, "select=*");
      if (!deniedOrEmpty(res)) fails.push(`${t}/${r}: ${res.status} ${res.rows.length} filas`);
    });
    report(fails);
  }, T);

  test("anónimo: denegado en todas las tablas (select, insert, update, delete) y en las RPC", async () => {
    const anon = restAs(null);
    const fails: string[] = [];
    for (const t of tables) {
      const sel = await anon.select(t, "select=*");
      if (!denied(sel)) fails.push(`${t} select: ${sel.status} ${sel.rows.length}`);
      const row = await cloneRow("A", t);
      const ins = await anon.insert(t, row);
      if (!denied(ins) || (await rowJson(t, String(row[pkOf[t]])))) fails.push(`${t} insert: ${ins.status}`);
      const before = await rowJson(t, idOf("A", t));
      const up = await anon.update(t, match(t, idOf("A", t)), { tenant_id: A });
      const del = await anon.remove(t, match(t, idOf("A", t)));
      if (!denied(up) || !denied(del) || JSON.stringify(before) !== JSON.stringify(await rowJson(t, idOf("A", t))))
        fails.push(`${t} update/delete: ${up.status}/${del.status}`);
    }
    for (const v of ["finance_account_balances", "supply_stock"]) {
      const r = await anon.select(v);
      if (!denied(r)) fails.push(`${v}: ${r.status}`);
    }
    const rpc = await anon.rpc("lead_drawer", { p_lead_id: idOf("A", "leads") });
    if (!denied(rpc)) fails.push(`rpc lead_drawer: ${rpc.status}`);
    report(fails);
  }, T);

  const presidenteClaims = (extra: Record<string, unknown>) => ({
    sub: seeded.users["A:presidente"].id,
    aud: "authenticated",
    role: "authenticated",
    email: seeded.users["A:presidente"].email,
    ...extra,
  });

  test("control: un JWT authenticated con app_metadata.tenant_id=A ve sus filas", async () => {
    const res = await restAs(signJwt(presidenteClaims({ app_metadata: { tenant_id: A } }))).select("contacts", "select=id,tenant_id");
    expect(res.status).toBe(200);
    expect(tenantsIn(res)).toEqual([A]);
  });

  test("claim tenant_id de primer nivel en un usuario normal: ignorado (no ve nada)", async () => {
    const api = restAs(signJwt(presidenteClaims({ tenant_id: A })));
    const fails: string[] = [];
    for (const t of tables) {
      const r = await api.select(t, "select=*");
      if (!deniedOrEmpty(r)) fails.push(`${t}: ${r.rows.length}`);
    }
    report(fails);
  }, T);

  test("tenant_id de primer nivel NO pisa app_metadata en un usuario normal", async () => {
    const res = await restAs(signJwt(presidenteClaims({ tenant_id: B, app_metadata: { tenant_id: A } }))).select("contacts", "select=id,tenant_id");
    expect(tenantsIn(res)).toEqual([A]);
  });

  test("user_metadata.tenant_id: ignorado (no ve nada)", async () => {
    const api = restAs(signJwt(presidenteClaims({ user_metadata: { tenant_id: A } })));
    const fails: string[] = [];
    for (const t of tables) {
      const r = await api.select(t, "select=*");
      if (!deniedOrEmpty(r)) fails.push(`${t}: ${r.rows.length}`);
    }
    report(fails);
  }, T);
});

describe("tenant_service (JWT firmado por el servidor)", () => {
  test("A ve solo A (y su fila sembrada), B ve solo B, en todas las tablas", async () => {
    const fails: string[] = [];
    for (const k of ["A", "B"] as const) {
      const api = restAs(signTenantServiceJwt(TENANTS[k].id, 300));
      for (const t of tables) {
        const r = await api.select(t, "select=*");
        // 0040: donde el código no lee por getTenantDb, tenant_service no lee nada
        if (!tenantServiceCan(t, "select")) {
          if (r.status !== 403 || r.rows.length) fails.push(`${k}/${t}: esperado 403 (sin select), ${r.status} ${r.rows.length}`);
          continue;
        }
        const ids = r.rows.map((x) => String((x as Record<string, unknown>)[pkOf[t]]));
        if (r.status !== 200 || tenantsIn(r).some((x) => x !== TENANTS[k].id) || !ids.includes(idOf(k, t)))
          fails.push(`${k}/${t}: ${r.status} ${tenantsIn(r)} propia=${ids.includes(idOf(k, t))} ${r.error ?? ""}`);
        const other = await api.select(t, `tenant_id=eq.${k === "A" ? B : A}`);
        if (other.rows.length) fails.push(`${k}/${t}: ve la otra ONG`);
      }
    }
    report(fails);
  }, T);

  test("sin claim tenant_id, con ONG suspendida o con tenant_id solo en app_metadata: nada", async () => {
    const tokens = {
      sinTenant: signTenantServiceJwt(null, 300),
      suspendida: signTenantServiceJwt(C, 300),
      basura: signJwt({ role: "tenant_service", tenant_id: "no-es-uuid" }, 300),
      appMetadata: signJwt({ role: "tenant_service", app_metadata: { tenant_id: A } }, 300),
    };
    const fails: string[] = [];
    for (const [name, tok] of Object.entries(tokens)) {
      const api = restAs(tok);
      for (const t of tables) {
        const r = await api.select(t, "select=*");
        if (!deniedOrEmpty(r)) fails.push(`${name}/${t}: ${r.status} ${r.rows.length}`);
      }
    }
    report(fails);
  }, T);

  test("A: insert con tenant_id de B, mover fila propia a B, y update/delete de B: sin efecto", async () => {
    const api = restAs(signTenantServiceJwt(A, 300));
    const fails: string[] = [];
    for (const t of tables) {
      const row = await cloneRow("B", t);
      const ins = await api.insert(t, row);
      if (!denied(ins) || (await rowJson(t, String(row[pkOf[t]])))) fails.push(`${t} insert B: ${ins.status}`);
      const mv = await api.update(t, match(t, idOf("A", t)), { tenant_id: B });
      if (!denied(mv) || (await rowJson(t, idOf("A", t)))?.tenant_id !== A) fails.push(`${t} mover a B: ${mv.status}`);
      const before = await rowJson(t, idOf("B", t));
      const up = await api.update(t, match(t, idOf("B", t)), { tenant_id: B });
      const del = await api.remove(t, match(t, idOf("B", t)));
      if (up.rows.length || del.rows.length || JSON.stringify(before) !== JSON.stringify(await rowJson(t, idOf("B", t))))
        fails.push(`${t} update/delete B: ${up.rows.length}/${del.rows.length}`);
    }
    report(fails);
  }, T);

  test("A: insert propio sin tenant_id queda en A; tablas de plataforma denegadas", async () => {
    const api = restAs(signTenantServiceJwt(A, 300));
    const ins = await api.insert("contacts", { display_name: "Alta server-side" });
    expect(ins.status).toBe(201);
    expect(tenantsIn(ins)).toEqual([A]);
    for (const t of PLATFORM_TABLES) expect(denied(await api.select(t)), t).toBe(true);
  });
});

/** Tabla → permiso de la matriz (permissions.ts) que habilita leerla. Solo tablas cuya política coincide 1:1 con un permiso. */
const READ_PERMISSION: Record<string, Permission> = {
  leads: "bandeja",
  conversations: "bandeja",
  messages: "bandeja",
  finance_accounts: "finanzas",
  finance_movements: "finanzas",
  suppliers: "finanzas",
  dispensations: "dispensario",
  strains: "catalogo",
  org_documents: "ajustes",
};

describe("permisos dentro de la propia ONG (sin regresión)", () => {
  test("presidente de A ve su fila sembrada en cada tabla, salvo las solo-servidor", async () => {
    const api = asUser(seeded, "A", "presidente");
    const fails: string[] = [];
    for (const t of tables) {
      const r = await api.select(t, match(t, idOf("A", t)));
      const sees = r.rows.length === 1;
      if (sees === SERVER_ONLY_TABLES.includes(t)) fails.push(`${t}: ve=${sees} ${r.status} ${r.error ?? ""}`);
    }
    report(fails);
  }, T);

  test("paciente de A solo ve su propio perfil", async () => {
    const api = asUser(seeded, "A", "paciente");
    const fails: string[] = [];
    for (const t of tables) {
      const r = await api.select(t, "select=*");
      const expected = t === "profiles" ? [seeded.users["A:paciente"].id] : [];
      const got = r.rows.map((x) => String((x as Record<string, unknown>)[pkOf[t]]));
      if (JSON.stringify(got) !== JSON.stringify(expected)) fails.push(`${t}: ${got.length} filas`);
    }
    report(fails);
  }, T);

  test("lectura por rol según la matriz de permissions.ts (tablas con permiso 1:1)", async () => {
    const fails: string[] = [];
    for (const [t, perm] of Object.entries(READ_PERMISSION)) {
      for (const r of ROLE_KEYS) {
        const res = await asUser(seeded, "A", r).select(t, match(t, idOf("A", t)));
        const sees = res.rows.length === 1;
        if (sees !== can(r, perm)) fails.push(`${t}/${r}: ve=${sees} matriz=${can(r, perm)}`);
      }
    }
    report(fails);
  }, T);

  test("escrituras del staff: paciente no inserta; presidente sí (ticket por ONG y turno superpuesto rechazado)", async () => {
    const pac = await asUser(seeded, "A", "paciente").insert("contacts", { display_name: "x" });
    expect(denied(pac)).toBe(true);
    const pres = asUser(seeded, "A", "presidente");
    const disp = await pres.insert("dispensations", {
      member_id: idOf("A", "members"),
      member_dni: "D1",
      member_name: "Socio",
      strain_id: idOf("A", "strains"),
      strain_name: "Cepa",
      quantity: 1,
    });
    expect(disp.status, disp.error).toBe(201);
    expect(tenantsIn(disp)).toEqual([A]);
    expect(Number((disp.rows[0] as { ticket_number: number }).ticket_number)).toBeGreaterThan(0);
    // btree_gist (ahora en extensions) sigue sosteniendo appointments_no_overlap
    const overlap = await pres.insert("appointments", {
      contact_id: idOf("A", "contacts"),
      doctor_id: idOf("A", "doctors"),
      starts_at: "2030-01-01T10:10:00Z",
      ends_at: "2030-01-01T10:20:00Z",
    });
    expect(overlap.status).toBe(400);
    expect(overlap.error).toContain("appointments_no_overlap");
    const free = await pres.insert("appointments", {
      contact_id: idOf("A", "contacts"),
      doctor_id: idOf("A", "doctors"),
      starts_at: "2030-01-02T10:00:00Z",
      ends_at: "2030-01-02T10:30:00Z",
    });
    expect(free.status, free.error).toBe(201);
  });

  test("service_role sigue viendo todas las ONG (bypassrls) y el alta de usuario crea el perfil", async () => {
    const all = await serviceRest().select("contacts", `select=tenant_id&tenant_id=in.(${A},${B})`);
    expect(tenantsIn(all).sort()).toEqual([A, B].sort());
    const env = localEnv();
    const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const email = seedEmail("A", "paciente").replace("@", "-extra@");
    const { data, error } = await admin.auth.admin.createUser({ email, password: "Iso-Test-Pass-2030!", email_confirm: true, app_metadata: { tenant_id: A } });
    expect(error).toBeNull();
    const { rows } = await db.query("select tenant_id from public.profiles where id = $1", [data.user!.id]);
    expect(rows).toEqual([{ tenant_id: A }]);
  });
});

