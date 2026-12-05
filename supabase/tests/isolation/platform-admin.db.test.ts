import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 2 de la Fase 6: administración de ONG por el servicio de plataforma contra la base real.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const actor = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
let db: Client;
let seeded: Seeded;
let admin: typeof import("@/lib/platform/admin");

const visibleLeads = async (t: "A" | "B") => (await asUser(seeded, t, "presidente").select("members", "select=id")).rows.length;

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.INTEGRATIONS_KEK_1 = Buffer.alloc(32, 9).toString("base64");
  process.env.INTEGRATIONS_KEK_CURRENT = "1";
  admin = await import("@/lib/platform/admin");
  seeded = await seedTenants();
  db = await getDb();
}, T);

afterAll(async () => {
  await db?.query("update public.tenants set status = 'active', suspended_at = null, cancelled_at = null, purge_after = null where id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.query("delete from public.platform_audit_log where action like 'tenant.%' and tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

const banned = async (id: string) => (await db.query("select banned_until > now() as b from auth.users where id = $1", [id])).rows[0].b === true;

describe("bloqueo en Auth (base real)", () => {
  test("suspender A bloquea a sus usuarios y no a los de B; reactivar desbloquea salvo disabled_at", async () => {
    const { buildAlias } = await import("@/lib/identity/alias");
    const mine = {
      a1: seeded.users["A:presidente"].id,
      a2: seeded.users["A:administracion"].id,
      b1: seeded.users["B:presidente"].id,
    };
    await db.query("delete from public.tenant_users where auth_user_id = any($1::uuid[])", [Object.values(mine)]);
    const add = (id: string, t: string, n: string, dis: boolean) =>
      db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email, disabled_at) values ($1, $2, $3, $4, $5)", [
        id, t, `${n}@bans.example.com`, buildAlias(t, id), dis ? new Date().toISOString() : null,
      ]);
    await add(mine.a1, A, "a1", false);
    await add(mine.a2, A, "a2", true); // deshabilitado por la ONG
    await add(mine.b1, B, "b1", false);
    try {
      await admin.changeTenantStatus(actor, A, "suspended", "prueba de bloqueo");
      expect(await banned(mine.a1)).toBe(true);
      expect(await banned(mine.a2)).toBe(true);
      expect(await banned(mine.b1)).toBe(false);

      await admin.changeTenantStatus(actor, A, "active", "fin de la prueba");
      expect(await banned(mine.a1)).toBe(false);
      expect(await banned(mine.a2)).toBe(true); // sigue bloqueado: lo deshabilitó la ONG
      expect(await banned(mine.b1)).toBe(false);

      // resync idempotente: con la ONG activa no cambia nada; con la ONG suspendida bloquea de nuevo a todos los de A
      await admin.resyncTenantBans(actor, A);
      expect(await banned(mine.a1)).toBe(false);
      await db.query("update public.tenants set status = 'suspended' where id = $1", [A]);
      await admin.resyncTenantBans(actor, A);
      expect(await banned(mine.a1)).toBe(true);
      expect(await banned(mine.b1)).toBe(false);
    } finally {
      await db.query("update public.tenants set status = 'active', suspended_at = null where id = $1", [A]);
      await admin.resyncTenantBans(actor, A);
      await admin.resyncTenantBans(actor, B);
      await db.query("update auth.users set banned_until = null where id = any($1::uuid[])", [Object.values(mine)]);
      await db.query("delete from public.tenant_users where auth_user_id = any($1::uuid[])", [Object.values(mine)]);
    }
  }, T);
});

describe("changeTenantStatus (base real)", () => {
  test("suspender a A la deja sin acceso por RLS, B queda intacta, y reactivar restaura", async () => {
    const before = { a: await visibleLeads("A"), b: await visibleLeads("B") };
    expect(before.a).toBeGreaterThan(0);
    expect(before.b).toBeGreaterThan(0);

    await admin.changeTenantStatus(actor, A, "suspended", "prueba de suspensión");
    expect(await visibleLeads("A")).toBe(0);
    expect(await visibleLeads("B")).toBe(before.b);
    const { rows } = await db.query("select status, status_reason from public.tenants where id = $1", [A]);
    expect(rows[0]).toMatchObject({ status: "suspended", status_reason: "prueba de suspensión" });

    await admin.changeTenantStatus(actor, A, "active", "prueba de reactivación");
    expect(await visibleLeads("A")).toBe(before.a);
    expect(await visibleLeads("B")).toBe(before.b);
  }, T);

  test("cancelar fija purge_after con la retención pedida y deja la auditoría sin PII", async () => {
    await admin.changeTenantStatus(actor, B, "cancelled", "baja de prueba", 30);
    const { rows } = await db.query("select status, purge_after, cancelled_at from public.tenants where id = $1", [B]);
    expect(rows[0].status).toBe("cancelled");
    const days = (new Date(rows[0].purge_after).getTime() - new Date(rows[0].cancelled_at).getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
    expect(await visibleLeads("B")).toBe(0);

    const log = await db.query("select actor_id, actor_role, reason, meta from public.platform_audit_log where tenant_id = $1 and action = 'tenant.status.cancelled'", [B]);
    expect(log.rows).toHaveLength(1);
    expect(log.rows[0].meta).toEqual({ from: "active", to: "cancelled", retention_days: 30 });

    await admin.changeTenantStatus(actor, B, "active", "arrepentimiento");
    expect((await db.query("select purge_after from public.tenants where id = $1", [B])).rows[0].purge_after).toBeNull();
  }, T);

  test("una transición inválida lanza y no deja auditoría", async () => {
    const n = async () => Number((await db.query("select count(*) from public.platform_audit_log where tenant_id = $1", [A])).rows[0].count);
    const before = await n();
    await expect(admin.changeTenantStatus(actor, A, "active", "ya está activa")).rejects.toThrow();
    expect(await n()).toBe(before);
  }, T);

  test("listTenants no incluye _platform y getTenantDetail(_platform) es null", async () => {
    const list = await admin.listTenants();
    expect(list.some((t) => t.slug === "_platform")).toBe(false);
    expect(list.some((t) => t.id === A)).toBe(true);
    expect(await admin.getTenantDetail("00000000-0000-4000-8000-0000000000ff")).toBeNull();
  }, T);
});

describe("ONG cancelada o purgada (base real)", () => {
  test("assignPlan y setTenantLimitsOverride se niegan y no recrean tenant_limits", async () => {
    await db.query("delete from public.tenant_limits where tenant_id = $1", [B]);
    await admin.changeTenantStatus(actor, B, "cancelled", "baja de prueba");
    try {
      const plan = (await db.query("select id from public.plans where active limit 1")).rows[0].id;
      await expect(admin.assignPlan(actor, B, plan)).rejects.toThrow("tenant_not_operable");
      await expect(admin.setTenantLimitsOverride(actor, B, { messagesMonth: 1, nluMonth: 1, hardBlock: false, staffMax: null, membersMax: null, storageMb: null })).rejects.toThrow("tenant_not_operable");
      expect((await db.query("select count(*)::int n from public.tenant_limits where tenant_id = $1", [B])).rows[0].n).toBe(0);
    } finally {
      await admin.changeTenantStatus(actor, B, "active", "fin de la prueba");
    }
  }, T);
});
