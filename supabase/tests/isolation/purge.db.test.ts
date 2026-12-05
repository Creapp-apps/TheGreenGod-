import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 4 de la Fase 6: purga verificable contra la base y Storage reales. La ONG A (sembrada, con un Presidente único,
// usuarios de Auth, archivos en los 5 buckets, una integración y un dominio propio) se cancela y se purga; B y TGG tienen que
// quedar idénticas (mismos conteos y mismo hash del contenido).

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const TGG = "00000000-0000-4000-8000-000000000001";
const BUCKETS = ["landing-media", "doctor-photos", "strain-images", "finance-receipts", "org-documents"] as const;
const ALL_BUCKETS = [...BUCKETS, "platform-exports"] as const;

let db: Client;
let sb: SupabaseClient;
let seeded: Seeded;
let purge: typeof import("@/lib/platform/purge");
let exporter: typeof import("@/lib/platform/export");

const tenantTables = async () =>
  (
    await db.query<{ table_name: string }>(
      `select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE' order by 1`,
    )
  ).rows.map((r) => r.table_name);

/** Conteo y hash del contenido de TODAS las filas de una ONG (tablas con tenant_id, su fila de tenants, sus usuarios de Auth y sus archivos). */
async function snapshot(tenant: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of await tenantTables()) {
    const r = await db.query(`select count(*)::int n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from public.${t} x where tenant_id = $1`, [tenant]);
    out[t] = `${r.rows[0].n}:${r.rows[0].h}`;
  }
  const tn = await db.query("select md5(x::text) h from public.tenants x where id = $1", [tenant]);
  out.tenants = tn.rows[0].h;
  const au = await db.query(
    "select count(*)::int n, md5(coalesce(string_agg(u.id::text || u.email, '|' order by u.id), '')) h from auth.users u where u.id in (select auth_user_id from public.tenant_users where tenant_id = $1)",
    [tenant],
  );
  out.auth_users = `${au.rows[0].n}:${au.rows[0].h}`;
  const so = await db.query("select count(*)::int n, md5(coalesce(string_agg(bucket_id || name, '|' order by bucket_id, name), '')) h from storage.objects where name like $1", [`${tenant}/%`]);
  out.storage = `${so.rows[0].n}:${so.rows[0].h}`;
  return out;
}
const storageCount = async (tenant: string) => Number((await db.query("select count(*) from storage.objects where name like $1", [`${tenant}/%`])).rows[0].count);
/** Objetos de la ONG en un conjunto de buckets (otros archivos de tests pueden haber dejado objetos bajo `A/`: no se asume un número fijo). */
const objectsIn = async (tenant: string, buckets: readonly string[]) =>
  Number((await db.query("select count(*) from storage.objects where name like $1 and bucket_id = any($2::text[])", [`${tenant}/%`, [...buckets]])).rows[0].count);
const authCount = async (ids: string[]) => Number((await db.query("select count(*) from auth.users where id = any($1::uuid[])", [ids])).rows[0].count);

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  seeded = await seedTenants();
  db = await getDb();
  sb = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  purge = await import("@/lib/platform/purge");
  exporter = await import("@/lib/platform/export");

  for (const tenant of [A, B]) {
    for (const bucket of ALL_BUCKETS) {
      for (const p of [`${tenant}/uno.txt`, `${tenant}/carpeta/dos.txt`]) {
        const { error } = await sb.storage.from(bucket).upload(p, new Blob([`contenido ${p}`]), { upsert: true, contentType: "text/plain" });
        if (error) throw new Error(`no se pudo subir ${bucket}/${p}: ${error.message}`);
      }
    }
    await db.query("insert into public.tenant_integrations (tenant_id, provider, secrets_encrypted, key_version, status) values ($1, 'meta', '\\xdeadbeef', 1, 'connected') on conflict do nothing", [tenant]);
    await db.query("insert into public.tenant_domains (tenant_id, hostname, kind, status) values ($1, $2, 'custom', 'pending') on conflict do nothing", [tenant, `purga-${tenant.slice(0, 4)}.example.org`]);
  }
}, T);

afterAll(async () => {
  for (const tenant of [A, B]) for (const bucket of ALL_BUCKETS) {
    const { data } = await sb.storage.from(bucket).list(tenant, { limit: 100 });
    await sb.storage.from(bucket).remove((data ?? []).filter((o) => o.id).map((o) => `${tenant}/${o.name}`)).catch(() => {});
    await sb.storage.from(bucket).remove([`${tenant}/carpeta/dos.txt`]).catch(() => {});
  }
  await db?.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.query("update public.tenants set status = 'active', cancelled_at = null, purge_after = null, purged_at = null where id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await cleanupTenants();
  await db?.end();
}, T);

describe("purga de ONG (base y Storage reales)", () => {
  test("una ONG cancelada pero NO vencida no se purga: se niega y no toca nada", async () => {
    await db.query("select public.set_tenant_status($1, 'cancelled', 'baja de prueba', 30)", [A]);
    const before = await snapshot(A);
    expect(await purge.listPurgeableTenantIds(50)).not.toContain(A);
    await expect(purge.purgeTenant(A)).rejects.toThrow("not_purgeable");
    expect(await snapshot(A)).toEqual(before);
    expect(await objectsIn(A, ALL_BUCKETS)).toBeGreaterThanOrEqual(ALL_BUCKETS.length * 2);
  }, T);

  test("la exportación no incluye secretos ni hashes y deja una entrada de auditoría", async () => {
    const { unzipSync, strFromU8 } = await import("fflate");
    const out = await exporter.exportTenant({ id: "11111111-1111-4111-8111-111111111111", role: "owner" }, A);
    const expectedFiles = await objectsIn(A, BUCKETS);
    expect(expectedFiles).toBeGreaterThanOrEqual(BUCKETS.length * 2);
    expect(out.files).toBe(expectedFiles);
    const entries: Record<string, Uint8Array> = {};
    for (const part of out.parts) {
      const res = await fetch(part.signedUrl);
      expect(res.status).toBe(200);
      Object.assign(entries, unzipSync(new Uint8Array(await res.arrayBuffer())));
    }
    for (const [name, bytes] of Object.entries(entries)) {
      if (!name.endsWith(".csv")) continue;
      const text = strFromU8(bytes);
      expect(text, name).not.toMatch(/secrets_encrypted|token_hash|deadbeef|_hash|webhook_key/);
    }
    expect(Object.keys(entries).filter((n) => n.startsWith("archivos/"))).toHaveLength(expectedFiles);
    const audit = await db.query("select actor_role, meta from public.platform_audit_log where tenant_id = $1 and action = 'tenant.export'", [A]);
    expect(audit.rows).toHaveLength(out.parts.length); // una entrada por parte
    // el ZIP quedó en platform-exports: se borra con la purga
    expect(await objectsIn(A, ["platform-exports"])).toBeGreaterThan(2);
  }, T);

  test("vencida: purga completa; B y TGG idénticas; la auditoría sobrevive; el slug sigue reservado; repetir falla limpio", async () => {
    await db.query("update public.tenants set purge_after = now() - interval '1 minute' where id = $1", [A]);
    expect(await purge.listPurgeableTenantIds(50)).toContain(A);
    const filesBefore = await objectsIn(A, ALL_BUCKETS);
    const beforeB = await snapshot(B);
    const beforeTgg = await snapshot(TGG);
    const aUsers = Object.entries(seeded.users).filter(([k]) => k.startsWith("A:")).map(([, u]) => u.id);
    const bUsers = Object.entries(seeded.users).filter(([k]) => k.startsWith("B:")).map(([, u]) => u.id);
    expect(await authCount(aUsers)).toBe(aUsers.length);
    expect((await db.query("select count(*)::int n from public.profiles where tenant_id = $1 and role = 'presidente' and active", [A])).rows[0].n).toBe(1);

    // una falla a mitad (el proveedor de dominios cae): no se marca nada y el reintento completa
    await expect(
      purge.purgeTenant(A, {
        provider: {
          async remove() {
            throw new Error("proveedor caído");
          },
        } as never,
      }),
    ).rejects.toThrow("proveedor caído");
    expect((await db.query("select purged_at from public.tenants where id = $1", [A])).rows[0].purged_at).toBeNull();

    const res = await purge.purgeTenant(A);
    expect(res.authUsers).toBe(aUsers.length);
    expect(res.domains).toBe(1);
    expect(res.files).toBe(filesBefore);
    expect(res.tables.profiles).toBeGreaterThan(0);

    // A: sin filas, sin archivos, sin usuarios de Auth
    for (const t of await tenantTables()) {
      if (t === "platform_audit_log" || t === "platform_alerts") continue;
      expect((await db.query(`select count(*)::int n from public.${t} where tenant_id = $1`, [A])).rows[0].n, `${t} quedó vacía`).toBe(0);
    }
    expect(await storageCount(A)).toBe(0);
    expect(await authCount(aUsers)).toBe(0);
    expect((await db.query("select count(*)::int n from public.tenant_users where tenant_id = $1", [A])).rows[0].n).toBe(0);
    expect((await db.query("select count(*)::int n from public.tenant_integrations where tenant_id = $1", [A])).rows[0].n).toBe(0);

    // B y TGG: mismos conteos y mismos hashes (incluye su fila de tenants, usuarios de Auth y archivos)
    expect(await snapshot(B)).toEqual(beforeB);
    expect(await snapshot(TGG)).toEqual(beforeTgg);
    expect(await authCount(bUsers)).toBe(bUsers.length);
    expect(await objectsIn(B, ALL_BUCKETS)).toBeGreaterThanOrEqual(ALL_BUCKETS.length * 2);

    // A conserva su fila (slug reservado) y la auditoría sobrevive, sin datos personales
    const a = (await db.query("select status, purged_at, slug from public.tenants where id = $1", [A])).rows[0];
    expect(a.status).toBe("cancelled");
    expect(a.purged_at).not.toBeNull();
    expect(a.slug).toBe(TENANTS.A.slug);
    const audit = await db.query("select actor_id, actor_role, meta from public.platform_audit_log where tenant_id = $1 and action = 'tenant.purge'", [A]);
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].actor_role).toBe("system");
    expect(audit.rows[0].meta).toMatchObject({ files: res.files, auth_users: aUsers.length, domains: 1 });
    expect((await db.query("select count(*)::int n from public.platform_audit_log where tenant_id = $1 and action = 'tenant.export'", [A])).rows[0].n).toBe(1);
    expect(await purge.listPurgeableTenantIds(50)).not.toContain(A);
    await expect(purge.purgeTenant(A)).rejects.toThrow("not_purgeable");
  }, T);
});
