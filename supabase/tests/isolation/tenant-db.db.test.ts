import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getTenantDb, signTenantServiceToken, TENANT_TABLES, type TenantDb, type TenantTable } from "@/lib/tenant/db";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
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

  test.each(MODES)("%s: lecturas y escrituras propias funcionan (insert → select → update → delete)", async (mode) => {
    const tdb = tenantDb(mode, A);
    const name = `Contrato ${mode} ${Date.now()}`;
    const ins = await tdb.from("contacts").insert({ display_name: name }).select("id, tenant_id").single();
    expect(ins.error).toBeNull();
    expect(ins.data?.tenant_id).toBe(A);
    const id = ins.data!.id;
    const upd = await tdb.from("contacts").update({ display_name: `${name} (editado)` }).eq("id", id).select("display_name");
    expect(upd.data).toEqual([{ display_name: `${name} (editado)` }]);
    const del = await tdb.from("contacts").delete().eq("id", id).select("id");
    expect(del.data).toEqual([{ id }]);
    const { rows } = await db.query("select count(*)::int as n from public.contacts where id = $1", [id]);
    expect(rows[0].n).toBe(0);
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

  test("jwt: ONG C (suspendida) → 0 filas", async () => {
    const tdb = tenantDb("jwt", C);
    for (const t of TABLES) {
      const { data } = await tdb.from(t).select("tenant_id");
      expect(data ?? [], t).toEqual([]);
    }
  }, T);
});

describe("plan B — supuestos del filtro", () => {
  test("toda FK entre tablas de public incluye tenant_id (los embebidos no cruzan de ONG)", async () => {
    const { rows } = await db.query(`
      select conrelid::regclass::text as tabla, conname
      from pg_constraint
      where contype = 'f' and connamespace = 'public'::regnamespace
        and confrelid::regclass::text not like 'auth.%'
        and not exists (select 1 from pg_attribute where attrelid = conrelid and attnum = any(conkey) and attname = 'tenant_id')`);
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
    expect(inTenantDb).toEqual(["business_settings"]);
  });
});
