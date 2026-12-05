import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Fase 7, Task 2: cupos contra la base real. Con hard_block y cupo = uso actual, A queda bloqueada y B sigue andando.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
let db: Client;
let quotas: typeof import("@/lib/usage/quotas");
let users: typeof import("@/lib/identity/users");
let storageMod: typeof import("@/lib/tenant/storage");

const setLimits = (tenant: string, staff: number | null, members: number | null, storageMb: number | null, hard: boolean) =>
  db.query(
    `insert into public.tenant_limits (tenant_id, staff_max, members_max, storage_mb, hard_block) values ($1, $2, $3, $4, $5)
     on conflict (tenant_id) do update set staff_max = $2, members_max = $3, storage_mb = $4, hard_block = $5`,
    [tenant, staff, members, storageMb, hard],
  );

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.TENANT_DB_MODE = "filter";
  quotas = await import("@/lib/usage/quotas");
  users = await import("@/lib/identity/users");
  storageMod = await import("@/lib/tenant/storage");
  await seedTenants();
  db = await getDb();
}, T);

beforeEach(async () => {
  await db.query("delete from public.tenant_limits where tenant_id = any($1::uuid[])", [[A, B]]);
  quotas.invalidateStorageUsage(A);
  quotas.invalidateStorageUsage(B);
});

afterAll(async () => {
  await db?.query("delete from public.tenant_limits where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("cupos (base real)", () => {
  test("staff: con hard_block y cupo = uso actual, createTenantUser falla para A (sin crear usuario de Auth) y anda para B", async () => {
    const used = (await quotas.getQuotaSummary(A)).find((q) => q.kind === "staff")!.used;
    await setLimits(A, used, null, null, true);
    const before = (await db.query("select count(*)::int n from auth.users")).rows[0].n;
    const r = await users.createTenantUser(A, { loginEmail: "cupo-a@example.com", fullName: "Cupo A", role: "tesoreria", invite: false, password: "una-clave-larga-123" });
    expect(r).toEqual({ ok: false, error: "cupo_staff" });
    expect((await db.query("select count(*)::int n from auth.users")).rows[0].n).toBe(before);

    const rb = await users.createTenantUser(B, { loginEmail: "cupo-b@example.com", fullName: "Cupo B", role: "tesoreria", invite: false, password: "una-clave-larga-123" });
    expect(rb.ok).toBe(true);
    if (rb.ok) await users.deleteTenantUser(B, rb.userId);
  }, T);

  test("socios: el cupo de A bloquea; sin tope o sin hard_block no", async () => {
    const used = (await quotas.getQuotaSummary(A)).find((q) => q.kind === "members")!.used;
    await setLimits(A, null, used, null, true);
    await expect(quotas.assertQuota(A, "members")).rejects.toMatchObject({ code: "cupo_socios" });
    await expect(quotas.assertQuota(B, "members")).resolves.toBeUndefined();
    await setLimits(A, null, used, null, false);
    await expect(quotas.assertQuota(A, "members")).resolves.toBeUndefined();
  }, T);

  test("almacenamiento: upload falla para A (no sube nada) y anda para B", async () => {
    await setLimits(A, null, null, 0, true);
    const path = `quota-${Date.now()}.txt`;
    await expect(storageMod.getTenantStorage(A).upload("org-documents", path, new Blob(["hola"]))).rejects.toMatchObject({ code: "cupo_almacenamiento" });
    expect((await db.query("select count(*)::int n from storage.objects where bucket_id = 'org-documents' and name = $1", [`${A}/${path}`])).rows[0].n).toBe(0);

    const full = await storageMod.getTenantStorage(B).upload("org-documents", path, new Blob(["hola"]));
    try {
      expect(full).toBe(`${B}/${path}`);
    } finally {
      await storageMod.getTenantStorage(B).remove("org-documents", [full]);
    }
  }, T);
});
