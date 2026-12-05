import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Fix G5 (I2): getTenantSiteBase contra PostgREST real. El filtro `tenants!inner(status)` + eq("tenants.status","active")
// de la rama de dominio propio solo se probaba con un fake. Una ONG SUSPENDIDA con dominio verificado y primario no
// devuelve ese dominio; una activa sí.
const T = 240_000;
const A = TENANTS.A.id;
const C = TENANTS.C.id; // sembrada suspendida
let db: Client;
let site: typeof import("@/lib/platform/tenants");
const saved = { r: process.env.MIONG_ROOT_DOMAIN, n: process.env.NODE_ENV };

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.MIONG_ROOT_DOMAIN = "miong.test";
  site = await import("@/lib/platform/tenants");
  await seedTenants();
  db = await getDb();
  for (const [id, host] of [[A, "club-a.example.org"], [C, "club-c.example.org"]] as const) {
    await db.query(
      "insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at, is_primary) values ($1, $2, 'custom', 'verified', now(), true)",
      [id, host],
    );
  }
}, T);

afterAll(async () => {
  await db?.query("delete from public.tenant_domains where tenant_id = any($1::uuid[])", [[A, C]]).catch(() => {});
  await db?.end();
  if (saved.r === undefined) delete process.env.MIONG_ROOT_DOMAIN;
  else process.env.MIONG_ROOT_DOMAIN = saved.r;
  await cleanupTenants();
}, T);

describe("getTenantSiteBase contra la base real", () => {
  test("ONG activa con dominio verificado primario: devuelve ese dominio", async () => {
    site.resetTenantSiteBaseCache();
    expect(await site.getTenantSiteBase(A)).toContain("club-a.example.org"); // http y puerto fuera de producción
  });
  test("ONG suspendida con dominio verificado primario: NO devuelve ese dominio", async () => {
    site.resetTenantSiteBaseCache();
    const got = await site.getTenantSiteBase(C);
    expect(got ?? "").not.toContain("club-c.example.org");
  });
});
