import { randomBytes } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Fallo inyectable del paso del Presidente: createToken real, salvo cuando se pide que falle.
const inject = { failToken: false };
vi.mock("@/lib/identity/reset", async (orig) => {
  const real = await orig<typeof import("@/lib/identity/reset")>();
  return {
    ...real,
    createToken: async (...a: Parameters<typeof real.createToken>) => {
      if (inject.failToken) {
        inject.failToken = false;
        return null;
      }
      return real.createToken(...a);
    },
  };
});

// Task 3 de la Fase 6: alta de ONG idempotente contra la base real.

const T = 240_000;
const ROOT = "miong.test";
const actor = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
const rnd = () => randomBytes(3).toString("hex");
const created: string[] = []; // tenant ids
const authUsers: string[] = [];

let db: Client;
let prov: typeof import("@/lib/platform/provision");
let lookup: typeof import("@/lib/tenant/lookup");
let hostCache: typeof import("@/lib/tenant/host-cache");
const cfg = { rootDomain: ROOT, platformHost: `plataforma.${ROOT}`, devTenantSlug: null, production: false };

const newInput = (slug: string, email = `pres-${rnd()}@example.com`) => ({ slug, name: "ONG de Prueba", presidentEmail: email, presidentName: "Pía Presidenta", legalName: "Asociación de Prueba" });
const count = async (table: string, tenantId: string) => Number((await db.query(`select count(*) from public.${table} where tenant_id = $1`, [tenantId])).rows[0].count);
const host = async (slug: string) => {
  const cache = hostCache.createHostCache({ ttlMs: 1, negativeTtlMs: 1, maxEntries: 10 });
  return lookup.resolveHost(`${slug}.${ROOT}`, cfg, { cache });
};

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.MIONG_ROOT_DOMAIN = ROOT;
  process.env.PLATFORM_HOST = cfg.platformHost;
  delete process.env.RESEND_API_KEY;
  prov = await import("@/lib/platform/provision");
  lookup = await import("@/lib/tenant/lookup");
  hostCache = await import("@/lib/tenant/host-cache");
  db = await getDb();
}, T);

afterAll(async () => {
  if (created.length) {
    const users = await db.query("select auth_user_id from public.tenant_users where tenant_id = any($1::uuid[])", [created]).catch(() => ({ rows: [] }));
    await db.query("begin");
    try {
      await db.query("select set_config('app.tenant_purge', 'on', true)");
      await db.query("delete from auth.users where id = any($1::uuid[])", [[...authUsers, ...users.rows.map((r: { auth_user_id: string }) => r.auth_user_id)]]);
      for (const t of ["business_settings", "tenant_branding", "tenant_counters", "tenant_limits", "tenant_domains", "password_resets", "tenant_users", "profiles"]) {
        await db.query(`delete from public.${t} where tenant_id = any($1::uuid[])`, [created]);
      }
      await db.query("delete from public.tenant_slug_redirects where tenant_id = any($1::uuid[])", [created]);
      await db.query("delete from public.tenants where id = any($1::uuid[])", [created]);
      await db.query("commit");
    } catch (e) {
      await db.query("rollback");
      console.error("limpieza", e);
    }
    await db.query("begin");
    await db.query("set local session_replication_role = replica");
    await db.query("delete from public.platform_audit_log where tenant_id = any($1::uuid[])", [created]);
    await db.query("commit").catch(() => {});
  }
  await db?.end();
}, T);

describe("alta de ONG (base real)", () => {
  test("alta completa crea las filas esperadas, deja la ONG active y resuelve por host", async () => {
    const slug = `pv-${rnd()}`;
    const email = `pres-${rnd()}@example.com`;
    expect((await host(slug)).kind).toBe("not_found");
    const r = await prov.provisionTenant(actor, newInput(slug, email));
    created.push(r.tenantId);
    expect(r.status).toBe("active");
    expect(r.steps.every((s) => s.ok)).toBe(true);
    // el enlace trae la base de la ONG, no la del host de plataforma
    expect(r.inviteLink).toContain(`${slug}.${ROOT}`);
    expect(r.inviteLink).not.toContain("plataforma.");
    expect(r.inviteLink).toMatch(/\/invitacion\/[A-Za-z0-9_-]+$/);

    const t = (await db.query("select * from public.tenants where id = $1", [r.tenantId])).rows[0];
    expect(t).toMatchObject({ slug, name: "ONG de Prueba", status: "active" });
    expect(t.plan_id).not.toBeNull();
    expect(await count("tenant_branding", r.tenantId)).toBe(1);
    expect(await count("business_settings", r.tenantId)).toBe(4);
    expect(await count("tenant_counters", r.tenantId)).toBe(1);
    expect(await count("tenant_limits", r.tenantId)).toBe(1);
    const dom = (await db.query("select * from public.tenant_domains where tenant_id = $1", [r.tenantId])).rows;
    expect(dom).toHaveLength(1);
    expect(dom[0]).toMatchObject({ hostname: `${slug}.${ROOT}`, kind: "platform", status: "verified", is_primary: true });
    const pres = (await db.query("select role, active, full_name from public.profiles where tenant_id = $1", [r.tenantId])).rows;
    expect(pres).toEqual([{ role: "presidente", active: true, full_name: "Pía Presidenta" }]);
    expect(await count("tenant_users", r.tenantId)).toBe(1);
    const org = (await db.query("select value from public.business_settings where tenant_id = $1 and key = 'organization'", [r.tenantId])).rows[0].value;
    expect(org).toMatchObject({ display_name: "ONG de Prueba", legal_name: "Asociación de Prueba", contact_email: null });
    expect((await host(slug)).kind).toBe("tenant");
    // la auditoría no tiene el email
    const log = (await db.query("select action, meta, reason from public.platform_audit_log where tenant_id = $1", [r.tenantId])).rows;
    expect(log.map((l) => l.action)).toContain("tenant.provision.completed");
    expect(JSON.stringify(log)).not.toContain(email.split("@")[0]);
  }, T);

  test("falla en el paso del Presidente: queda provisioning, no resuelve por host, y el reintento reanuda sin duplicar", async () => {
    const slug = `pv-${rnd()}`;
    const email = `pres-${rnd()}@example.com`;
    inject.failToken = true;
    const first = await prov.provisionTenant(actor, newInput(slug, email));
    created.push(first.tenantId);
    expect(first.status).toBe("provisioning");
    expect(first.steps.find((s) => s.step === "president")?.ok).toBe(false);
    expect((await db.query("select status from public.tenants where id = $1", [first.tenantId])).rows[0].status).toBe("provisioning");
    expect((await host(slug)).kind).toBe("not_found"); // en provisioning no resuelve por host
    const firstUsers = await count("tenant_users", first.tenantId);
    expect(firstUsers).toBe(1);

    const second = await prov.provisionTenant(actor, newInput(slug, email));
    expect(second.tenantId).toBe(first.tenantId);
    expect(second.status).toBe("active");
    expect(second.inviteLink).toBeTruthy();
    expect(await count("tenant_users", first.tenantId)).toBe(1);
    expect(await count("profiles", first.tenantId)).toBe(1);
    expect(await count("business_settings", first.tenantId)).toBe(4);
    expect(await count("tenant_domains", first.tenantId)).toBe(1);
    expect((await db.query("select count(*) from auth.users where id in (select auth_user_id from public.tenant_users where tenant_id = $1)", [first.tenantId])).rows[0].count).toBe("1");

    const third = await prov.provisionTenant(actor, newInput(slug, email)); // alta ya completa: idempotente
    expect(third).toMatchObject({ tenantId: first.tenantId, status: "active", inviteLink: null });
  }, T);

  test("reintento con OTRO email sobre una ONG en provisioning -> error, no secuestra", async () => {
    const slug = `pv-${rnd()}`;
    inject.failToken = true;
    const first = await prov.provisionTenant(actor, newInput(slug));
    created.push(first.tenantId);
    await expect(prov.provisionTenant(actor, newInput(slug, "otro@example.com"))).rejects.toThrow(prov.ProvisionError);
    expect(await count("tenant_users", first.tenantId)).toBe(1);
    expect((await db.query("select status from public.tenants where id = $1", [first.tenantId])).rows[0].status).toBe("provisioning");
  }, T);

  test("slug reservado o ya usado -> error sin crear nada", async () => {
    const before = Number((await db.query("select count(*) from public.tenants")).rows[0].count);
    await expect(prov.provisionTenant(actor, newInput("admin"))).rejects.toThrow(prov.ProvisionError);
    await expect(prov.provisionTenant(actor, newInput("the-green-god"))).rejects.toThrow(prov.ProvisionError);
    expect(Number((await db.query("select count(*) from public.tenants")).rows[0].count)).toBe(before);
  }, T);

  test("slug que otra ONG dejó hace poco (redirección) -> error", async () => {
    const slug = `pv-${rnd()}`;
    const other = (await db.query("select id from public.tenants where slug = 'the-green-god'")).rows[0].id;
    await db.query("insert into public.tenant_slug_redirects (old_slug, tenant_id) values ($1, $2)", [slug, other]);
    try {
      await expect(prov.provisionTenant(actor, newInput(slug))).rejects.toThrow(prov.ProvisionError);
    } finally {
      await db.query("delete from public.tenant_slug_redirects where old_slug = $1", [slug]);
    }
  }, T);
});
