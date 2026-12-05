import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getTenantDb, signTenantServiceToken, TENANT_TABLES, TenantInactiveError, type TenantDb, type TenantTable } from "@/lib/tenant/db";
import { embeddedTables } from "@/lib/tenant/usage-scan";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { tenantServiceCan } from "./guard";
import { localEnv, restAs } from "./rest";
import { SEEDED_TABLES } from "./seed-catalog";

vi.mock("server-only", () => ({})); // db.ts es server-only; acá corre en Node

// Task 8 de la Fase 3: getTenantDb contra PostgREST real. La MISMA suite de contrato corre en los dos planes:
// plan A (`jwt`, aísla la RLS con el rol tenant_service) y plan B (`filter`, aísla el filtro inyectado).

const T = 240_000;
const MODES = ["jwt", "filter"] as const;
type Mode = (typeof MODES)[number];
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const C = TENANTS.C.id;
const ENV_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET", "TENANT_DB_MODE"];

let seeded: Seeded;
let db: Client;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

/** Tablas de ONG que la siembra llena (las de getTenantDb que tienen fila sembrada por ONG). */
const TABLES = TENANT_TABLES.filter((t) => SEEDED_TABLES.includes(t));
/** Columna que identifica la fila sembrada (business_settings no tiene id: su clave es `key`). */
const keyCol = (t: TenantTable) => (t === "business_settings" ? "key" : "id");

function tenantDb(mode: Mode, tenantId: string): TenantDb {
  process.env.TENANT_DB_MODE = mode;
  return getTenantDb(tenantId);
}

/** Huella de todas las filas de una ONG en las tablas sembradas: si algo de B cambia, cambia la huella. */
async function fingerprint(tenantId: string): Promise<string> {
  const parts: string[] = [];
  for (const t of TABLES) {
    const { rows } = await db.query(
      `select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h, count(*)::int as n from public.${t} x where tenant_id = $1`,
      [tenantId],
    );
    parts.push(`${t}:${rows[0].n}:${rows[0].h}`);
  }
  return parts.join(";");
}

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
}, T);

afterAll(async () => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await db?.end();
  await cleanupTenants();
}, T);

describe("getTenantDb — contrato común (PostgREST real)", () => {
  test("la siembra cubre las tablas de getTenantDb", () => {
    expect(TABLES.length).toBeGreaterThanOrEqual(25);
    for (const t of TABLES) expect(seeded.rowIds.B[t], t).toBeTruthy();
  });

  test.each(MODES)("%s: A lee solo filas de A en cada tabla sembrada", async (mode) => {
    const tdb = tenantDb(mode, A);
    for (const t of TABLES) {
      const { data, error } = await tdb.from(t).select("tenant_id");
      // 0040: en el plan A, tenant_service no lee las tablas que el código no lee (el plan B usa service_role)
      if (mode === "jwt" && !tenantServiceCan(t, "select")) {
        expect(error?.code, t).toBe("42501");
        continue;
      }
      expect(error, t).toBeNull();
      const rows = (data ?? []) as { tenant_id: string }[];
      expect(rows.length, t).toBeGreaterThanOrEqual(1);
      expect(rows.filter((r) => r.tenant_id !== A), t).toEqual([]);
    }
    // pedir la fila de B por id no la trae
    const { data } = await tdb.from("contacts").select("id").eq("id", seeded.rowIds.B.contacts);
    expect(data).toEqual([]);
    // los recursos embebidos también son de A (FK compuestas con tenant_id)
    const emb = await tdb.from("leads").select("id, contacts(tenant_id)");
    expect(emb.error).toBeNull();
    for (const r of (emb.data ?? []) as unknown as { contacts: { tenant_id: string } | null }[]) expect(r.contacts?.tenant_id ?? A).toBe(A);
  }, T);

  test.each(MODES)("%s: update/delete por id de B → 0 filas y B intacto (huella md5)", async (mode) => {
    const before = await fingerprint(B);
    const tdb = tenantDb(mode, A);
    for (const t of TABLES) {
      const col = keyCol(t);
      const val = seeded.rowIds.B[t];
      // se reescribe la misma clave con su propio valor: si llegara a la fila, la huella igual cambiaría por updated_at
      const upd = await tdb.from(t).update({ [col]: val } as never).eq(col as never, val as never).select(col);
      expect(upd.data ?? [], `update ${t}`).toEqual([]);
      const del = await tdb.from(t).delete().eq(col as never, val as never).select(col);
      expect(del.data ?? [], `delete ${t}`).toEqual([]);
    }
    expect(await fingerprint(B)).toBe(before);
  }, T);

  // doctors: el código hace los cuatro comandos (tenant-service-grants.json), así que funciona igual en los dos planes.
  test.each(MODES)("%s: lecturas y escrituras propias funcionan (insert → select → update → delete)", async (mode) => {
    expect(["select", "insert", "update", "delete"].every((op) => tenantServiceCan("doctors", op as "select"))).toBe(true);
    const tdb = tenantDb(mode, A);
    const name = `Contrato ${mode} ${Date.now()}`;
    const ins = await tdb.from("doctors").insert({ full_name: name }).select("id, tenant_id").single();
    expect(ins.error).toBeNull();
    expect(ins.data?.tenant_id).toBe(A);
    const id = ins.data!.id;
    const upd = await tdb.from("doctors").update({ full_name: `${name} (editado)` }).eq("id", id).select("full_name");
    expect(upd.data).toEqual([{ full_name: `${name} (editado)` }]);
    const del = await tdb.from("doctors").delete().eq("id", id).select("id");
    expect(del.data).toEqual([{ id }]);
    const { rows } = await db.query("select count(*)::int as n from public.doctors where id = $1", [id]);
    expect(rows[0].n).toBe(0);
  }, T);

  test("jwt: un comando que el código no usa falla aunque la fila sea propia (contacts no se borra; 0040)", async () => {
    expect(tenantServiceCan("contacts", "delete")).toBe(false);
    const del = await tenantDb("jwt", A).from("contacts").delete().eq("id", seeded.rowIds.A.contacts).select("id");
    expect(del.error?.code).toBe("42501");
    const { rows } = await db.query("select count(*)::int as n from public.contacts where id = $1", [seeded.rowIds.A.contacts]);
    expect(rows[0].n).toBe(1);
  }, T);

  test.each(MODES)("%s: tenant_id ajeno en el cuerpo → rechazado antes de enviar; B intacto", async (mode) => {
    const before = await fingerprint(B);
    const tdb = tenantDb(mode, A);
    expect(() => tdb.from("contacts").insert({ display_name: "colado", tenant_id: B })).toThrow();
    expect(() => tdb.from("contacts").update({ tenant_id: B }).eq("id", seeded.rowIds.A.contacts)).toThrow();
    expect(() => tdb.from("business_settings").upsert({ key: "colado", value: {}, tenant_id: B })).toThrow();
    expect(await fingerprint(B)).toBe(before);
  }, T);

  test.each(MODES)("%s: upsert con el id de una fila de B no la pisa", async (mode) => {
    const before = await fingerprint(B);
    const tdb = tenantDb(mode, A);
    // sin tenant_id en el conflicto: se rechaza antes de enviar
    expect(() => tdb.from("contacts").upsert({ id: seeded.rowIds.B.contacts, display_name: "pisado" })).toThrow();
    // con (tenant_id, id): (A, id de B) no choca por esa clave; la clave primaria lo rechaza
    const r = await tdb.from("contacts").upsert({ id: seeded.rowIds.B.contacts, display_name: "pisado" }, { onConflict: "tenant_id,id" });
    expect(r.error).not.toBeNull();
    // ignoreDuplicates (ON CONFLICT DO NOTHING): no escribe nada
    await tdb.from("contacts").upsert({ id: seeded.rowIds.B.contacts, display_name: "pisado" }, { ignoreDuplicates: true });
    expect(await fingerprint(B)).toBe(before);
  }, T);

  test.each(MODES)("%s: no hay rpc ni tablas de plataforma", (mode) => {
    const tdb = tenantDb(mode, A) as unknown as Record<string, unknown>;
    expect(tdb.rpc).toBeUndefined();
    expect(() => (tdb as unknown as TenantDb).from("tenants" as never)).toThrow();
  });
});

describe("plan A — solo jwt", () => {
  test("jwt: token vencido hace 31 s → 401 (gracia de PostgREST ≤ 30 s)", async () => {
    const secret = localEnv().JWT_SECRET;
    const expired = signTenantServiceToken(A, { secret, now: () => Date.now() - (30 + 31) * 1000 });
    const r = await restAs(expired).select("contacts", "select=id");
    expect(r.status).toBe(401);
    // control: un token vigente sí entra
    const ok = await restAs(signTenantServiceToken(A, { secret })).select("contacts", "select=id");
    expect(ok.status).toBe(200);
    expect(ok.rows.length).toBeGreaterThanOrEqual(1);
  });

  test("jwt: la RLS sola también corta a la ONG C (suspendida): token crudo → 0 filas", async () => {
    const raw = restAs(signTenantServiceToken(C, { secret: localEnv().JWT_SECRET }));
    for (const t of TABLES) {
      const r = await raw.select(t, "select=tenant_id");
      expect(r.rows, t).toEqual([]);
    }
  }, T);
});

describe("ONG no activa — los dos planes se comportan igual", () => {
  test.each(MODES)("%s: ONG C (suspendida) → toda consulta rechaza con TenantInactiveError y C queda intacta", async (mode) => {
    const before = await fingerprint(C);
    const tdb = tenantDb(mode, C);
    for (const t of TABLES) {
      await expect(tdb.from(t).select("tenant_id"), t).rejects.toBeInstanceOf(TenantInactiveError);
    }
    await expect(tdb.from("contacts").insert({ display_name: "en suspendida" })).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(tdb.from("contacts").update({ display_name: "x" }).eq("id", seeded.rowIds.C.contacts)).rejects.toBeInstanceOf(TenantInactiveError);
    await expect(tdb.from("contacts").delete().eq("id", seeded.rowIds.C.contacts)).rejects.toBeInstanceOf(TenantInactiveError);
    expect(await fingerprint(C)).toBe(before);
  }, T);
});

describe("select con embebidos — los dos planes", () => {
  // Formas con las que el review alcanzó tablas de plataforma desde una tabla de ONG.
  const REJECTED = [
    "key, tenants(*, tenant_users(*), password_resets(*))",
    "*, t:tenants(*)",
    "*, tenants!inner(id, slug, status)",
    "*, ...tenants(slug)",
    "*,\n  tenants (\n *)",
    '*, "tenants"(*)',
  ];
  test.each(MODES)("%s: la consulta del re-review (\\\" dentro de un alias entrecomillado) se rechaza antes de enviar", (mode) => {
    const tdb = tenantDb(mode, A);
    const q = '"x\\"y":tenant_id,tenants(id,status,tenant_users(*),password_resets(*)),"z\\"w":tenant_id';
    expect(() => tdb.from("business_settings").select(q as never)).toThrow();
    expect(() => tdb.from("business_settings").select('id,"contacts"(id)' as never)).toThrow();
  });

  test.each(MODES)("%s: filtros, order y referencedTable sobre embebidos de ONG funcionan; sobre plataforma lanzan", async (mode) => {
    const tdb = tenantDb(mode, A);
    const q = () => tdb.from("leads").select("id, contacts(display_name)");
    const ok = await q().or("display_name.ilike.%a%,email.ilike.%a%", { referencedTable: "contacts" }).order("display_name" as never, { referencedTable: "contacts" }).limit(5, { referencedTable: "contacts" });
    expect(ok.error).toBeNull();
    expect(() => q().eq("tenants.status" as never, "active" as never)).toThrow();
    expect(() => q().order("name" as never, { referencedTable: "tenants" })).toThrow();
  }, T);

  test.each(MODES)("%s: un embebido de una tabla de plataforma se rechaza antes de enviar", (mode) => {
    const tdb = tenantDb(mode, A);
    for (const sel of REJECTED) expect(() => tdb.from("business_settings").select(sel as never), sel).toThrow();
  });

  // Embebidos que el código usa hoy (grep de `.select(` con paréntesis en src/, tablas de ONG).
  const USED: [TenantTable, string][] = [
    ["lead_events", "kind,data,created_at,actor:profiles!lead_events_actor_id_fkey(full_name)"],
    ["finance_movements", "id,kind,amount,occurred_on,description,transfer_group_id,account:finance_accounts(name),category:finance_categories(name),member:members(first_name,last_name)"],
    ["purchases", "id,purchased_on,total,notes,receipt_path,supplier:suppliers(name),account:finance_accounts(name),items:purchase_items(quantity,unit_price,supply:supplies(name,unit))"],
    ["members", "*,contact:contacts(id,display_name,phone,email)"],
    ["leads", "contact_id,notes,contact:contacts(display_name,phone,email)"],
    ["case_events", "*,case:reprocann_cases(id,status,contact:contacts(display_name))"],
    ["leads", "id,channel_source,created_at,contacts(display_name)"],
    ["appointments", "id,starts_at,status,doctors(full_name),contacts(display_name)"],
    ["reprocann_cases", "id,expires_at,contacts(display_name)"],
  ];
  test.each(MODES)("%s: los embebidos de tablas de ONG que usa el código siguen funcionando contra PostgREST", async (mode) => {
    const tdb = tenantDb(mode, A);
    for (const [table, sel] of USED) {
      const { error } = await tdb.from(table).select(sel as never);
      // 0040: en el plan A solo andan si tenant_service lee todas las tablas del select (algunos de estos selects
      // los hace el cliente de sesión, no getTenantDb: finanzas)
      const all = [table, ...embeddedTables(sel)];
      if (mode === "jwt" && !all.every((t) => tenantServiceCan(t, "select"))) expect(error?.code, `${table}: ${sel}`).toBe("42501");
      else expect(error, `${table}: ${sel}`).toBeNull();
    }
  }, T);
});

describe("plan B — supuestos del filtro", () => {
  test("toda FK entre tablas de ONG une tenant_id con tenant_id (los embebidos no cruzan de ONG)", async () => {
    // Se compara par a par conkey[i] ↔ confkey[i]: no alcanza con que tenant_id esté en la FK, tiene que apuntar
    // al tenant_id de la tabla referenciada. Quedan afuera las FK a auth.* y a public.tenants (tenant_id → tenants.id).
    const { rows } = await db.query(`
      select c.conrelid::regclass::text as tabla, c.conname
      from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and c.confrelid::regclass::text not like 'auth.%'
        and c.confrelid <> 'public.tenants'::regclass
        and c.conrelid <> 'public.tenants'::regclass -- tenants.plan_id → plans (0048): tabla de plataforma, no de ONG
        and not exists (
          select 1
          from unnest(c.conkey, c.confkey) as k(src, dst)
          join pg_attribute sa on sa.attrelid = c.conrelid and sa.attnum = k.src
          join pg_attribute da on da.attrelid = c.confrelid and da.attnum = k.dst
          where sa.attname = 'tenant_id' and da.attname = 'tenant_id')`);
    expect(rows).toEqual([]);
  });

  test("las FK a public.tenants salen de la columna tenant_id", async () => {
    const { rows } = await db.query(`
      select c.conrelid::regclass::text as tabla, c.conname
      from pg_constraint c
      where c.contype = 'f' and c.confrelid = 'public.tenants'::regclass
        and (array_length(c.conkey, 1) <> 1
          or (select attname from pg_attribute where attrelid = c.conrelid and attnum = c.conkey[1]) <> 'tenant_id')`);
    expect(rows).toEqual([]);
  });

  test("las tablas con clave primaria que incluye tenant_id son las que db.ts trata así (upsert sin onConflict)", async () => {
    const { rows } = await db.query(`
      select c.conrelid::regclass::text as tabla
      from pg_constraint c
      where c.contype = 'p' and c.connamespace = 'public'::regnamespace
        and exists (select 1 from pg_attribute where attrelid = c.conrelid and attnum = any(c.conkey) and attname = 'tenant_id')
      order by 1`);
    const inTenantDb = rows.map((r) => String(r.tabla).replace(/^public\./, "")).filter((t) => (TENANT_TABLES as readonly string[]).includes(t));
    expect(inTenantDb).toEqual(["business_settings", "tenant_branding"]);
  });
});
