import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createHarness, isDenied, type Harness, type Outcome } from "./app-harness";
import { cleanupTenants, PLATFORM_ROLE_KEYS, SEED_PASSWORD, seedTenants, TENANTS, type PlatformRoleKey } from "./fixtures";
import { localEnv } from "./rest";

// Task 9 de la Fase 6: superadmin REAL (usuario `_platform` + platform_admins + TOTP enrolado → aal2) corriendo las
// Server Actions reales de src/app/plataforma/** contra la base local. Matriz rol × acción: el `owner` hace lo que la
// tabla de capacidades permite y deja su fila de auditoría; los demás roles reciben notFound SIN efectos en la base
// (ni una fila de auditoría de éxito). Sin aal2 → /plataforma/mfa; con la sesión en un host de ONG → denegado sin efectos.

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("./app-harness")).nextHeadersMock);
vi.mock("next/cache", async () => (await import("./app-harness")).nextCacheMock);
vi.mock("next/server", async (orig) => (await import("./app-harness")).nextServerMock(await orig<object>()));

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const TGG = "00000000-0000-4000-8000-000000000001";
const rnd = () => randomBytes(3).toString("hex");
const REASON = "motivo de prueba del arnés";
const CRON_SECRET = `roles-cron-${rnd()}`;

let h: Harness;
const adminId: Partial<Record<PlatformRoleKey, string>> = {};
const createdTenants: string[] = [];
const createdPlans: string[] = [];
let provisioned: { id: string; slug: string } | null = null;

type Mods = {
  ong: typeof import("@/app/plataforma/(panel)/ong/[id]/actions");
  nueva: typeof import("@/app/plataforma/(panel)/ong/nueva/actions");
  planes: typeof import("@/app/plataforma/(panel)/planes/actions");
  alertas: typeof import("@/app/plataforma/(panel)/alertas/actions");
  soporte: typeof import("@/app/plataforma/(panel)/ong/[id]/soporte/actions");
  audit: typeof import("@/app/plataforma/(panel)/auditoria/page");
  sup: typeof import("@/lib/platform/support");
  cron: typeof import("@/app/api/cron/purga/route");
};
let m: Mods;

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const q = async (sql: string, args: unknown[] = []) => (await h.db.query(sql, args)).rows;
const count = async (sql: string, args: unknown[] = []) => Number((await q(sql, args))[0].n);

/** Huella global de todo lo que las acciones de plataforma pueden tocar (incluye TODA la auditoría). */
async function state(): Promise<string> {
  const parts: string[] = [];
  for (const [label, sql] of [
    ["tenants", "select * from public.tenants"],
    ["plans", "select * from public.plans"],
    ["limits", "select * from public.tenant_limits"],
    ["alerts", "select * from public.platform_alerts"],
    ["grants", "select * from public.support_access_grants"],
    ["settings", "select * from public.support_access_settings"],
    ["audit", "select * from public.platform_audit_log"],
    ["admins", "select * from public.platform_admins"],
    ["tenant_users", "select * from public.tenant_users"],
  ] as const) {
    const r = await q(`select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) hh from (${sql}) x`);
    parts.push(`${label}:${r[0].n}:${r[0].hh}`);
  }
  return parts.join(";");
}
const auditBy = async (actor: string, action?: string, tenant?: string) =>
  q(
    "select actor_role, tenant_id, action from public.platform_audit_log where actor_id = $1 and ($2::text is null or action = $2) and ($3::uuid is null or tenant_id = $3) order by id",
    [actor, action ?? null, tenant ?? null],
  );
const as = <T,>(role: PlatformRoleKey, fn: () => Promise<T>, opts?: { aal?: 1 | 2; host?: "platform" | "ong" }) => h.withPlatformAdmin(role, opts, fn);
const notFound = (o: Outcome) => o.kind === "not-found" && o.status === 404;
const okValue = (o: Outcome) => o.kind === "value" && (o.value as { ok?: boolean }).ok === true;

beforeAll(async () => {
  const env = localEnv();
  process.env.INTEGRATIONS_KEK_1 = Buffer.alloc(32, 9).toString("base64");
  process.env.INTEGRATIONS_KEK_CURRENT = "1";
  process.env.CRON_SECRET = CRON_SECRET;
  const seeded = await seedTenants();
  h = await createHarness(seeded, { tenant: "A", role: "presidente" });
  for (const r of PLATFORM_ROLE_KEYS) adminId[r] = (await h.platformAdmin(r)).id;
  // la ONG A habilita el soporte (lo hace su Presidente): sin eso nadie puede pedir un acceso
  m = {
    ong: await import("@/app/plataforma/(panel)/ong/[id]/actions"),
    nueva: await import("@/app/plataforma/(panel)/ong/nueva/actions"),
    planes: await import("@/app/plataforma/(panel)/planes/actions"),
    alertas: await import("@/app/plataforma/(panel)/alertas/actions"),
    soporte: await import("@/app/plataforma/(panel)/ong/[id]/soporte/actions"),
    audit: await import("@/app/plataforma/(panel)/auditoria/page"),
    sup: await import("@/lib/platform/support"),
    cron: await import("@/app/api/cron/purga/route"),
  };
  await m.sup.setSupportEnabled(A, true, seeded.users["A:presidente"].id);
  void env;
}, T);

afterAll(async () => {
  const db = h?.db;
  if (db) {
    const ids = [...createdTenants];
    try {
      const users = ids.length ? (await db.query("select auth_user_id from public.tenant_users where tenant_id = any($1::uuid[])", [ids])).rows.map((r) => r.auth_user_id) : [];
      await db.query("begin");
      await db.query("select set_config('app.tenant_purge', 'on', true)");
      if (users.length) await db.query("delete from auth.users where id = any($1::uuid[])", [users]);
      for (const t of ["business_settings", "tenant_branding", "tenant_counters", "tenant_limits", "tenant_domains", "password_resets", "tenant_users", "profiles", "support_access_grants", "support_access_settings", "tenant_integrations"]) {
        if (ids.length) await db.query(`delete from public.${t} where tenant_id = any($1::uuid[])`, [ids]).catch(() => {});
      }
      if (ids.length) {
        await db.query("delete from public.tenant_slug_redirects where tenant_id = any($1::uuid[])", [ids]).catch(() => {});
        await db.query("delete from public.tenants where id = any($1::uuid[])", [ids]);
      }
      await db.query("commit");
    } catch (e) {
      await db.query("rollback").catch(() => {});
      console.error("limpieza de ONG de prueba", e);
    }
    await db.query("update public.tenants set plan_id = (select id from public.plans where name = 'Piloto') where id = any($1::uuid[])", [[A, B]]).catch(() => {});
    if (createdPlans.length) await db.query("delete from public.plans where id = any($1::uuid[])", [createdPlans]).catch(() => {});
    await db.query("delete from public.support_access_grants where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
    await db.query("delete from public.support_access_settings where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
    await db.query("delete from public.platform_alerts where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
    // la auditoría es de solo agregado: se borra sin triggers, solo lo de estas pruebas
    await db.query("begin");
    await db.query("set local session_replication_role = replica");
    await db.query("delete from public.platform_audit_log where actor_id = any($1::uuid[]) or tenant_id = any($2::uuid[])", [Object.values(adminId), [...ids, A, B]]);
    await db.query("commit").catch(() => {});
    await h.close();
  }
  await cleanupTenants();
}, T);

// ─── La matriz: cada acción, quién puede, qué cambia y qué audita ─────────────────────────────────────────────────

type ActionCase = {
  name: string;
  /** roles con la capacidad (el resto recibe 404) */
  allowed: PlatformRoleKey[];
  prepare?: () => Promise<void>;
  run: () => Promise<unknown>;
  expectOk: (o: Outcome, role: PlatformRoleKey) => void;
  verify: () => Promise<void>;
  audit: { action: string; tenant?: () => string | undefined };
  /** se repite la acción por cada rol permitido (idempotente); si no, solo la corre el primer rol permitido */
  repeatable?: boolean;
};

const newSlug = () => `pr-${rnd()}`;
let planId = "";
let alertId = 0;
let grantId = "";
let pendingSlug = "";

const CASES: ActionCase[] = [
  {
    name: "provisionTenantAction (alta de ONG)",
    allowed: ["owner"],
    prepare: async () => void (pendingSlug = newSlug()),
    run: () => m.nueva.provisionTenantAction(undefined, fd({ slug: pendingSlug, name: "ONG Roles", presidentEmail: `pres-${rnd()}@example.com`, presidentName: "Pía Presidenta" })),
    expectOk: (o) => {
      expect(okValue(o)).toBe(true);
      const r = (o as { value: { result: { tenantId: string; status: string } } }).value.result;
      createdTenants.push(r.tenantId);
      provisioned = { id: r.tenantId, slug: pendingSlug };
      expect(r.status).toBe("active");
    },
    verify: async () => {
      const t = (await q("select status from public.tenants where slug = $1", [pendingSlug]))[0];
      expect(t?.status).toBe("active");
    },
    audit: { action: "tenant.provision.completed", tenant: () => provisioned?.id },
  },
  {
    name: "savePlanAction (plan nuevo)",
    allowed: ["owner"],
    run: () => m.planes.savePlanAction(undefined, fd({ name: `Plan roles ${rnd()}`, messagesMonth: "100", nluMonth: "50", staffMax: "7", membersMax: "70", storageMb: "700", active: "on" })),
    expectOk: (o) => expect(okValue(o)).toBe(true),
    verify: async () => {
      const p = (await q("select id from public.plans where name like 'Plan roles %' order by created_at desc limit 1"))[0];
      expect(p).toBeTruthy();
      planId = p.id;
      createdPlans.push(p.id);
      expect((await q("select staff_max, members_max, storage_mb from public.plans where id = $1", [p.id]))[0]).toEqual({ staff_max: 7, members_max: 70, storage_mb: 700 });
    },
    audit: { action: "plan.create" },
  },
  {
    name: "assignPlanAction",
    allowed: ["owner"],
    run: () => m.ong.assignPlanAction(undefined, fd({ tenantId: A, planId })),
    expectOk: (o) => expect(okValue(o)).toBe(true),
    verify: async () => expect((await q("select plan_id from public.tenants where id = $1", [A]))[0].plan_id).toBe(planId),
    audit: { action: "tenant.plan.assign", tenant: () => A },
  },
  {
    name: "setLimitsAction (topes propios)",
    allowed: ["owner"],
    run: () => m.ong.setLimitsAction(undefined, fd({ tenantId: A, messagesMonth: "777", nluMonth: "", staffMax: "9", membersMax: "", storageMb: "900", hardBlock: "on" })),
    expectOk: (o) => expect(okValue(o)).toBe(true),
    verify: async () =>
      expect(await count("select count(*)::int n from public.tenant_limits where tenant_id = $1 and messages_month = 777 and staff_max = 9 and members_max is null and storage_mb = 900", [A])).toBe(1),
    audit: { action: "tenant.limits.override", tenant: () => A },
  },
  {
    name: "exportTenantAction",
    allowed: ["owner"],
    run: () => m.ong.exportTenantAction(undefined, fd({ tenantId: A })),
    expectOk: (o) => {
      expect(okValue(o)).toBe(true);
      const urls = (o as { value: { urls?: string[] } }).value.urls ?? [];
      expect(urls.length).toBeGreaterThan(0);
      for (const u of urls) expect(u).toMatch(/^https?:\/\//);
    },
    verify: async () => {},
    audit: { action: "tenant.export", tenant: () => A },
  },
  {
    name: "resyncBansAction",
    allowed: ["owner"],
    run: () => m.ong.resyncBansAction(undefined, fd({ tenantId: A })),
    expectOk: (o) => expect(okValue(o)).toBe(true),
    verify: async () => {},
    audit: { action: "tenant.bans.resync", tenant: () => A },
  },
  {
    name: "resolveAlertAction",
    allowed: ["owner"],
    prepare: async () => {
      alertId = Number((await q("insert into public.platform_alerts (tenant_id, kind, severity, dedupe_key) values ($1, 'roles.prueba', 'warning', $2) returning id", [A, `roles:${rnd()}`]))[0].id);
    },
    run: () => m.alertas.resolveAlertAction(undefined, fd({ alertId: String(alertId) })),
    expectOk: (o) => expect(okValue(o)).toBe(true),
    verify: async () => expect((await q("select resolved_at from public.platform_alerts where id = $1", [alertId]))[0].resolved_at).not.toBeNull(),
    audit: { action: "alert.resolve", tenant: () => A },
  },
  {
    name: "requestSupportGrantAction (pedir acceso de soporte)",
    allowed: ["owner", "support"],
    repeatable: true,
    run: () => m.soporte.requestSupportGrantAction(undefined, fd({ tenantId: A, reason: "diagnóstico de la integración", minutes: "15" })),
    expectOk: (o) => {
      expect(o.kind).toBe("redirect");
      expect((o as { location: string }).location).toMatch(new RegExp(`^/plataforma/ong/${A}/soporte\\?acceso=`));
    },
    verify: async () => expect(await count("select count(*)::int n from public.support_access_grants where tenant_id = $1", [A])).toBeGreaterThan(0),
    audit: { action: "support.grant.request", tenant: () => A },
  },
  {
    name: "revokeSupportGrantPanelAction",
    allowed: ["owner", "support"],
    prepare: async () => {
      grantId = (await m.sup.requestSupportGrant({ id: adminId.owner!, role: "owner" }, A, "grant para revocar", 30)).grantId;
    },
    run: () => m.soporte.revokeSupportGrantPanelAction(undefined, fd({ tenantId: A, grantId })),
    expectOk: (o) => expect(okValue(o)).toBe(true),
    verify: async () => expect((await q("select revoked_at from public.support_access_grants where id = $1", [grantId]))[0].revoked_at).not.toBeNull(),
    audit: { action: "support.grant.revoke", tenant: () => A },
  },
];

describe("matriz rol × acción (superadmin real en aal2)", () => {
  for (const c of CASES) {
    test(c.name, async () => {
      // 1) roles sin la capacidad: 404, CERO efectos (ni siquiera una fila de auditoría) y nada de lo que hace la acción
      for (const role of PLATFORM_ROLE_KEYS.filter((r) => !c.allowed.includes(r))) {
        await c.prepare?.();
        const before = await state();
        const o = await as(role, () => h.invoke(c.run));
        expect(notFound(o), `${role}: ${JSON.stringify(o)}`).toBe(true);
        expect(await state(), `${role} no cambia nada`).toEqual(before);
        // (state() incluye toda la auditoría: ninguna fila nueva, de éxito o no)
      }
      // 2) roles con la capacidad: la acción anda y deja su fila de auditoría con SU rol
      const runners = c.repeatable ? c.allowed : c.allowed.slice(0, 1);
      for (const role of runners) {
        await c.prepare?.();
        const o = await as(role, () => h.invoke(c.run));
        c.expectOk(o, role);
        await c.verify();
        const rows = await auditBy(adminId[role]!, c.audit.action, c.audit.tenant?.());
        expect(rows.length, `${role} auditó ${c.audit.action}`).toBeGreaterThan(0);
        expect(rows.every((r) => r.actor_role === role)).toBe(true);
      }
    }, T);
  }

  test("changeStatusAction: owner suspende y reactiva (audita cada una); support y readonly reciben 404 sin efectos", async () => {
    const run = (to: string) => () => m.ong.changeStatusAction(undefined, fd({ tenantId: A, to, reason: REASON, confirmSlug: TENANTS.A.slug }));
    for (const role of ["support", "readonly"] as const) {
      const before = await state();
      const o = await as(role, () => h.invoke(run("suspended")));
      expect(notFound(o)).toBe(true);
      expect(await state()).toEqual(before);
    }
    try {
      const sus = await as("owner", () => h.invoke(run("suspended")));
      expect(okValue(sus), JSON.stringify(sus)).toBe(true);
      expect((await q("select status from public.tenants where id = $1", [A]))[0].status).toBe("suspended");
      expect((await auditBy(adminId.owner!, "tenant.status.suspended", A)).length).toBe(1);
      const back = await as("owner", () => h.invoke(run("active")));
      expect(okValue(back), JSON.stringify(back)).toBe(true);
      expect((await q("select status from public.tenants where id = $1", [A]))[0].status).toBe("active");
      expect((await auditBy(adminId.owner!, "tenant.status.active", A)).length).toBe(1);
    } finally {
      await h.db.query("update public.tenants set status = 'active', suspended_at = null where id = $1", [A]);
    }
  }, T);

  test("support y readonly solo dejaron auditoría de lo que su rol permite (soporte); readonly, ninguna", async () => {
    expect(await auditBy(adminId.readonly!)).toEqual([]);
    const sup = await auditBy(adminId.support!);
    expect(sup.length).toBeGreaterThan(0);
    expect(sup.every((r) => r.action.startsWith("support.grant."))).toBe(true);
  }, T);

  test("leer la auditoría: los tres roles pueden (audit:read); en el host de ONG o sin aal2 no", async () => {
    for (const role of PLATFORM_ROLE_KEYS) {
      const o = await as(role, () => h.invoke(() => m.audit.default({ searchParams: Promise.resolve({}) })));
      expect(o.kind, `${role}: ${JSON.stringify(o)}`).toBe("value");
    }
    const noMfa = await as("readonly", () => h.invoke(() => m.audit.default({ searchParams: Promise.resolve({}) })), { aal: 1 });
    expect(noMfa).toEqual({ kind: "redirect", location: "/plataforma/mfa" });
    const ongHost = await as("owner", () => h.invoke(() => m.audit.default({ searchParams: Promise.resolve({}) })), { host: "ong" });
    expect(isDenied(ongHost)).toBe(true);
  }, T);
});

describe("sin aal2, desde un host de ONG y rol por input", () => {
  const ATTACKS: [string, () => Promise<unknown>][] = [
    ["provision", () => m.nueva.provisionTenantAction(undefined, fd({ slug: newSlug(), name: "ONG X", presidentEmail: `x-${rnd()}@example.com`, presidentName: "Equis" }))],
    ["changeStatus", () => m.ong.changeStatusAction(undefined, fd({ tenantId: B, to: "suspended", reason: REASON, confirmSlug: TENANTS.B.slug }))],
    ["assignPlan", () => m.ong.assignPlanAction(undefined, fd({ tenantId: B, planId: planId || A }))],
    ["setLimits", () => m.ong.setLimitsAction(undefined, fd({ tenantId: B, messagesMonth: "5", nluMonth: "5" }))],
    ["savePlan", () => m.planes.savePlanAction(undefined, fd({ name: `Plan colado ${rnd()}`, messagesMonth: "1", nluMonth: "1" }))],
    ["export", () => m.ong.exportTenantAction(undefined, fd({ tenantId: B }))],
    ["resyncBans", () => m.ong.resyncBansAction(undefined, fd({ tenantId: B }))],
    ["resolveAlert", () => m.alertas.resolveAlertAction(undefined, fd({ alertId: "1" }))],
    ["requestSupportGrant", () => m.soporte.requestSupportGrantAction(undefined, fd({ tenantId: A, reason: "diagnóstico no autorizado", minutes: "10" }))],
    ["revokeSupportGrant", () => m.soporte.revokeSupportGrantPanelAction(undefined, fd({ tenantId: A, grantId: "11111111-1111-4111-8111-111111111111" }))],
  ];

  test("owner sin aal2 (sesión de solo contraseña) → redirect a /plataforma/mfa y ningún efecto, en toda acción", async () => {
    for (const [name, run] of ATTACKS) {
      const before = await state();
      const o = await as("owner", () => h.invoke(run), { aal: 1 });
      expect(o, name).toEqual({ kind: "redirect", location: "/plataforma/mfa" });
      expect(await state(), name).toEqual(before);
    }
  }, T);

  test("owner aal2 presentado en el host de una ONG → denegado (login) y ningún efecto, en toda acción", async () => {
    for (const [name, run] of ATTACKS) {
      const before = await state();
      const o = await as("owner", () => h.invoke(run), { host: "ong" });
      expect(isDenied(o), `${name}: ${JSON.stringify(o)}`).toBe(true);
      expect(await state(), name).toEqual(before);
    }
  }, T);

  test("sesión de ONG (Presidente de A) en el host de plataforma → denegada, sin efectos", async () => {
    for (const [name, run] of ATTACKS) {
      const before = await state();
      const o = await h.withRequest("platform-host", () => h.invoke(run));
      expect(isDenied(o), `${name}: ${JSON.stringify(o)}`).toBe(true);
      expect(await state(), name).toEqual(before);
    }
  }, T);

  test("el rol no se puede cambiar por input ni por la sesión: manda platform_admins", async () => {
    const before = await state();
    const lies = { role: "owner", actorRole: "owner", admin_role: "owner", platformRole: "owner", "x-platform-role": "owner" };
    for (const role of ["support", "readonly"] as const) {
      const o = await as(role, () => h.invoke(() => m.ong.changeStatusAction(undefined, fd({ tenantId: B, to: "suspended", reason: REASON, confirmSlug: TENANTS.B.slug, ...lies }))));
      expect(notFound(o), role).toBe(true);
      const p = await as(role, () => h.invoke(() => m.planes.savePlanAction(undefined, fd({ name: `Plan mentira ${rnd()}`, messagesMonth: "1", nluMonth: "1", ...lies }))));
      expect(notFound(p), role).toBe(true);
    }
    // support SÍ puede pedir soporte: aunque diga role=owner, la auditoría guarda su rol real
    await as("support", () => h.invoke(() => m.soporte.requestSupportGrantAction(undefined, fd({ tenantId: A, reason: "diagnóstico con rol falso", minutes: "10", ...lies }))));
    const rows = await auditBy(adminId.support!, "support.grant.request", A);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.actor_role === "support")).toBe(true);
    expect((await q("select status from public.tenants where id = $1", [B]))[0].status).toBe("active");

    // y el propio superadmin, con su JWT real por PostgREST, no puede subirse el rol
    const env = localEnv();
    const sb = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const login = await sb.auth.signInWithPassword({ email: (await h.platformAdmin("readonly")).email, password: SEED_PASSWORD });
    expect(login.error).toBeNull();
    await sb.from("platform_admins").update({ role: "owner" }).eq("auth_user_id", adminId.readonly!);
    await sb.from("platform_admins").insert({ auth_user_id: adminId.readonly!, role: "owner" });
    expect((await q("select role from public.platform_admins where auth_user_id = $1", [adminId.readonly!]))[0].role).toBe("readonly");
    void before;
  }, T);
});

describe("ciclo de vida de una ONG alta → cancelar → cron de purga (base real)", () => {
  const cron = (secret: string | null = CRON_SECRET) => m.cron.GET(new Request("http://localhost/api/cron/purga", { headers: secret ? { authorization: `Bearer ${secret}` } : {} }));
  const tableSnap = async (tenant: string) => {
    const tables = (
      await q(`select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
               where c.table_schema = 'public' and c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE' and c.table_name not in ('platform_alerts','platform_audit_log') order by 1`)
    ).map((r) => r.table_name as string);
    const out: string[] = [];
    for (const t of tables) {
      const r = await q(`select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) hh from public.${t} x where tenant_id = $1`, [tenant]);
      out.push(`${t}:${r[0].n}:${r[0].hh}`);
    }
    out.push(`tenants:${(await q("select md5(x::text) hh from public.tenants x where id = $1", [tenant]))[0].hh}`);
    return out.join(";");
  };

  test("cancelar desde el panel: el cron NO purga antes de purge_after; vencido, purga solo esa ONG y B y TGG quedan idénticas", async () => {
    expect(provisioned, "la matriz crea la ONG de prueba").toBeTruthy();
    const P = provisioned!;
    // el cron exige su secret
    expect((await cron(null)).status).toBe(401);

    const cancel = await as("owner", () => h.invoke(() => m.ong.changeStatusAction(undefined, fd({ tenantId: P.id, to: "cancelled", reason: REASON, confirmSlug: P.slug }))));
    expect(okValue(cancel), JSON.stringify(cancel)).toBe(true);
    const t = (await q("select status, purge_after, purged_at from public.tenants where id = $1", [P.id]))[0];
    expect(t.status).toBe("cancelled");
    expect(new Date(t.purge_after).getTime()).toBeGreaterThan(Date.now());

    // antes de purge_after: el cron no la toca
    const filesBefore = await tableSnap(P.id);
    const early = await cron();
    expect(early.status).toBe(200);
    expect(await early.json()).toMatchObject({ purged: 0, failed: 0 });
    expect((await q("select purged_at from public.tenants where id = $1", [P.id]))[0].purged_at).toBeNull();
    expect(await tableSnap(P.id)).toEqual(filesBefore);

    // vencida (purge_after en el pasado por SQL): el cron la purga; B, A y TGG intactas
    await q("update public.tenants set purge_after = now() - interval '1 minute' where id = $1", [P.id]);
    const beforeB = await h.fingerprint("B");
    const beforeTgg = await tableSnap(TGG);
    const beforeA = await h.fingerprint("A");
    const users = (await q("select auth_user_id from public.tenant_users where tenant_id = $1", [P.id])).map((r) => r.auth_user_id as string);
    expect(users.length).toBeGreaterThan(0);

    const late = await cron();
    expect(late.status).toBe(200);
    expect(await late.json()).toMatchObject({ purged: 1, failed: 0 });
    expect((await q("select purged_at, status from public.tenants where id = $1", [P.id]))[0]).toMatchObject({ status: "cancelled" });
    expect((await q("select purged_at from public.tenants where id = $1", [P.id]))[0].purged_at).not.toBeNull();
    expect(await count("select count(*)::int n from auth.users where id = any($1::uuid[])", [users])).toBe(0);
    expect(await count("select count(*)::int n from public.tenant_users where tenant_id = $1", [P.id])).toBe(0);

    expect(await h.fingerprint("B")).toEqual(beforeB);
    expect(await h.fingerprint("A")).toEqual(beforeA);
    expect(await tableSnap(TGG)).toEqual(beforeTgg);
    expect((await q("select status from public.tenants where id = $1", [TGG]))[0].status).toBe("active");
    // el cron purgó una sola; repetirlo no hace nada más
    expect(await (await cron()).json()).toMatchObject({ purged: 0, failed: 0 });
  }, T);
});
