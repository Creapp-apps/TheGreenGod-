import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 6 de la Fase 6: soporte de solo lectura con habilitación de la ONG y vencimiento, contra la base real.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const owner = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
const support = { id: "22222222-2222-4222-8222-222222222222", role: "support" as const };
const readonly = { id: "33333333-3333-4333-8333-333333333333", role: "readonly" as const };
const REASON = "ayuda con la integración de Meta";

let db: Client;
let seeded: Seeded;
let sup: typeof import("@/lib/platform/support");

const grants = async (t: string) => (await db.query("select id, revoked_at from public.support_access_grants where tenant_id = $1", [t])).rows;
const reads = async (t: string) => Number((await db.query("select count(*) from public.platform_audit_log where tenant_id = $1 and action = 'support.diagnostics.read'", [t])).rows[0].count);
const wipe = async () => {
  await db.query("delete from public.support_access_grants where tenant_id = any($1::uuid[])", [[A, B]]);
  await db.query("delete from public.support_access_settings where tenant_id = any($1::uuid[])", [[A, B]]);
};

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  sup = await import("@/lib/platform/support");
  seeded = await seedTenants();
  db = await getDb();
  await wipe();
}, T);

afterAll(async () => {
  await wipe().catch(() => {});
  await db?.query("delete from public.platform_audit_log where action like 'support.%' and tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("soporte (base real)", () => {
  test("sin habilitación de la ONG no se crea grant; habilitar A no habilita B", async () => {
    await expect(sup.requestSupportGrant(owner, A, REASON, 15)).rejects.toMatchObject({ code: "support_disabled" });
    expect(await grants(A)).toHaveLength(0);
    await sup.setSupportEnabled(A, true, seeded.users["A:presidente"].id);
    await expect(sup.requestSupportGrant(owner, A, REASON, 15)).resolves.toBeTruthy();
    await expect(sup.requestSupportGrant(owner, B, REASON, 15)).rejects.toMatchObject({ code: "support_disabled" });
    expect(await grants(B)).toHaveLength(0);
  }, T);

  test("readonly no pide; minutes > 60 falla (y la base también lo rechaza)", async () => {
    await expect(sup.requestSupportGrant(readonly, A, REASON, 15)).rejects.toThrow("forbidden");
    await expect(sup.requestSupportGrant(support, A, REASON, 61)).rejects.toMatchObject({ code: "minutes_invalid" });
    await expect(
      db.query("insert into public.support_access_grants (tenant_id, admin_id, reason, granted_at, expires_at) values ($1, $2, 'x', now(), now() + interval '61 minutes')", [A, support.id]),
    ).rejects.toThrow();
  }, T);

  test("grant vencido no entra; el de A no sirve para B; cada lectura audita", async () => {
    await sup.setSupportEnabled(B, true, seeded.users["B:presidente"].id);
    const { grantId } = await sup.requestSupportGrant(owner, A, REASON, 30);
    const before = await reads(A);
    await expect(sup.getSupportDiagnostics(owner, A, grantId)).resolves.toBeTruthy();
    await expect(sup.getSupportDiagnostics(owner, A, grantId)).resolves.toBeTruthy();
    // una fila de auditoría por acceso y minuto: dos lecturas seguidas dejan una (o dos si cruzan el cambio de minuto)
    const after = await reads(A);
    expect(after).toBeGreaterThanOrEqual(before + 1);
    expect(after).toBeLessThanOrEqual(before + 2);

    await expect(sup.getSupportDiagnostics(owner, B, grantId)).rejects.toMatchObject({ code: "grant_invalid" });
    await expect(sup.getSupportDiagnostics(support, A, grantId)).rejects.toMatchObject({ code: "grant_invalid" });
    expect(await reads(B)).toBe(0);

    const old = await db.query(
      "insert into public.support_access_grants (tenant_id, admin_id, reason, granted_at, expires_at) values ($1, $2, 'vencido', now() - interval '2 hours', now() - interval '1 hour') returning id",
      [A, owner.id],
    );
    await expect(sup.getSupportDiagnostics(owner, A, old.rows[0].id)).rejects.toMatchObject({ code: "grant_invalid" });
  }, T);

  test("el diagnóstico no devuelve registros de negocio, aunque la ONG los tenga", async () => {
    const { grantId } = await sup.requestSupportGrant(owner, A, REASON, 30);
    const d = await sup.getSupportDiagnostics(owner, A, grantId);
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (keys.add(k), walk(x));
    };
    walk(d);
    expect([...keys].filter((k) => !sup.DIAGNOSTICS_KEYS.includes(k))).toEqual([]);
    // hay socios y conversaciones sembrados: se cuentan, pero ningún dato suyo sale
    expect(d.counts.find((c) => c.table === "members")!.count).toBeGreaterThan(0);
    const members = (await db.query("select first_name, last_name, dni from public.members where tenant_id = $1", [A])).rows;
    const json = JSON.stringify(d);
    for (const m of members) for (const v of [m.dni, `${m.first_name} ${m.last_name}`]) if (v && String(v).length > 5) expect(json).not.toContain(String(v));
    const msgs = (await db.query("select text from public.messages where tenant_id = $1 and text is not null limit 20", [A])).rows;
    for (const m of msgs) if (String(m.text).length > 8) expect(json).not.toContain(String(m.text));
  }, T);

  test("el Presidente de A ve solo los grants de A, y deshabilitar revoca los vigentes", async () => {
    await sup.requestSupportGrant(owner, B, "ayuda de la otra ONG", 30);
    const mine = await sup.listSupportGrants(A);
    expect(mine.length).toBeGreaterThan(0);
    const bIds = new Set((await grants(B)).map((r) => r.id));
    expect(mine.some((g) => bIds.has(g.id))).toBe(false);
    // revocar un grant de B como si fuera de A: opaco, y B sigue vigente
    const bId = [...bIds][0] as string;
    await expect(sup.revokeSupportGrant({ kind: "ong", userId: seeded.users["A:presidente"].id }, A, bId)).rejects.toMatchObject({ code: "grant_invalid" });
    expect((await grants(B)).find((r) => r.id === bId)!.revoked_at).toBeNull();

    await sup.setSupportEnabled(A, false, seeded.users["A:presidente"].id);
    expect(await sup.isSupportEnabled(A)).toBe(false);
    expect((await sup.listSupportGrants(A)).every((g) => !g.active)).toBe(true);
    expect((await grants(B)).find((r) => r.id === bId)!.revoked_at).toBeNull();
    const log = await db.query("select actor_role, meta from public.platform_audit_log where tenant_id = $1 and action = 'support.disable'", [A]);
    expect(log.rows[0].actor_role).toBe("ong");
  }, T);
});
