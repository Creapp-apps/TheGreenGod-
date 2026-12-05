import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

// ---- Base falsa en memoria: solo lo que usa provision.ts ----
type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
let failInsertOn: string | null = null;
const UNIQUE: Record<string, string[][]> = {
  tenants: [["slug"]],
  tenant_users: [["tenant_id", "login_email"]],
  tenant_domains: [["hostname"]],
  tenant_branding: [["tenant_id"]],
  business_settings: [["tenant_id", "key"]],
  tenant_counters: [["tenant_id", "key"]],
  tenant_limits: [["tenant_id"]],
};
const dupOf = (t: string, row: Row) => (UNIQUE[t] ?? []).some((cols) => db[t].some((r) => cols.every((c) => r[c] === row[c])));

function builder(table: string) {
  const st: { op: "select" | "insert" | "upsert" | "update"; filters: Array<(r: Row) => boolean>; payload?: Row; opts?: { ignoreDuplicates?: boolean }; single: boolean } = {
    op: "select",
    filters: [],
    single: false,
  };
  const run = () => {
    const rows = db[table] ?? (db[table] = []);
    if (st.op === "insert" || st.op === "upsert") {
      const row = { ...st.payload! };
      if (failInsertOn === table) {
        failInsertOn = null;
        return { data: null, error: { code: "XX000", message: "cortado" } };
      }
      if (dupOf(table, row)) {
        if (st.op === "upsert" && st.opts?.ignoreDuplicates) return { data: null, error: null };
        if (st.op === "upsert") {
          const cols = (UNIQUE[table] ?? [])[0];
          const hit = rows.find((r) => cols.every((c) => r[c] === row[c]));
          Object.assign(hit!, row);
          return { data: null, error: null };
        }
        return { data: null, error: { code: "23505", message: "dup" } };
      }
      if (table === "tenants") row.status = row.status ?? "provisioning";
      rows.push(row);
      return { data: st.single ? row : [row], error: null };
    }
    const hit = rows.filter((r) => st.filters.every((f) => f(r)));
    if (st.op === "update") {
      for (const r of hit) Object.assign(r, st.payload);
      return { data: hit, error: null };
    }
    return { data: st.single ? (hit[0] ?? null) : hit, error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    insert: (p: Row) => ((st.op = "insert"), (st.payload = p), b),
    upsert: (p: Row, o?: { ignoreDuplicates?: boolean }) => ((st.op = "upsert"), (st.payload = p), (st.opts = o), b),
    update: (p: Row) => ((st.op = "update"), (st.payload = p), b),
    eq: (c: string, v: unknown) => (st.filters.push((r) => r[c] === v), b),
    gt: (c: string, v: string) => (st.filters.push((r) => String(r[c]) > v), b),
    is: (c: string, v: unknown) => (st.filters.push((r) => (r[c] ?? null) === v), b),
    not: (c: string, _op: string, v: unknown) => (st.filters.push((r) => (r[c] ?? null) !== v), b),
    order: () => b,
    limit: () => b,
    maybeSingle: () => ((st.single = true), Promise.resolve(run())),
    single: () => ((st.single = true), Promise.resolve(run())),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}

const createUser = vi.fn();
// usuarios de Auth en memoria (solo lo que usa ensurePresident)
const authUsers = new Map<string, { id: string; email: string; app_metadata: Record<string, unknown> }>();
const getUserById = vi.fn(async (id: string) => {
  const user = authUsers.get(id);
  return user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 404, message: "not found" } };
});
const deleteUser = vi.fn(async (id: string) => {
  authUsers.delete(id);
  return { error: null as null | { message: string } };
});
const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
  if (fn === "set_tenant_status") {
    const t = db.tenants.find((r) => r.id === args.p_tenant);
    if (!t) return { error: { message: "tenant_not_found" } };
    t.status = args.p_to;
    t.status_reason = args.p_reason;
  }
  return { error: null };
});
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({ from: (t: string) => builder(t), rpc: (...a: [string, Record<string, unknown>]) => rpc(...a), auth: { admin: { createUser: (a: unknown) => createUser(a), deleteUser: (id: string) => deleteUser(id), getUserById: (id: string) => getUserById(id) } } }),
}));

const createToken = vi.fn();
const requestLinkBase = vi.fn(async () => null);
vi.mock("@/lib/identity/reset", async (orig) => ({
  ...(await orig<typeof import("@/lib/identity/reset")>()),
  createToken: (...a: unknown[]) => createToken(...a),
  voidPendingTokens: vi.fn(async () => true),
  requestLinkBase: () => requestLinkBase(),
}));
const send = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/mail/mailer", () => ({ getMailer: () => ({ send }) }));
const recordAudit = vi.fn(async (_e: unknown) => {});
vi.mock("./audit", () => ({ recordAudit: (e: unknown) => recordAudit(e) }));

const invalidateTenantCaches = vi.fn();
vi.mock("./invalidate", () => ({ invalidateTenantCaches: (id: string) => invalidateTenantCaches(id) }));

import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { provisionTenant, ProvisionError } from "./provision";

const actor = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
const PRES = { presidentEmail: "Ana.Presidenta@example.com", presidentName: "Ana Presidenta" };
const input = { slug: "mi-ong", name: "Mi ONG", legalName: "Asociación Mi ONG", cuit: "20-12345678-6", ...PRES };
let nextUser = 1;

beforeEach(() => {
  db = {
    tenants: [{ id: PLATFORM_TENANT_ID, slug: "_platform", name: "MiONG", status: "active" }],
    plans: [{ id: "plan-piloto", name: "Piloto", messages_month: null, nlu_month: null, hard_block: false, active: true }],
    tenant_slug_redirects: [],
    profiles: [],
  };
  nextUser = 1;
  createUser.mockReset();
  authUsers.clear();
  getUserById.mockClear();
  createUser.mockImplementation(async (a: { id?: string; email: string; app_metadata: Record<string, unknown> }) => {
    const id = a.id ?? `00000000-0000-4000-8000-${String(nextUser++).padStart(12, "0")}`;
    authUsers.set(id, { id, email: a.email, app_metadata: a.app_metadata });
    db.profiles.push({ id, tenant_id: [...db.tenants].at(-1)!.id, role: "paciente", active: true });
    return { data: { user: { id } }, error: null };
  });
  deleteUser.mockClear();
  failInsertOn = null;
  rpc.mockClear();
  send.mockClear();
  requestLinkBase.mockClear();
  recordAudit.mockClear();
  invalidateTenantCaches.mockClear();
  createToken.mockReset();
  createToken.mockImplementation(async (_db: unknown, _t: string, _u: string, _k: string, base: string) => ({ id: "tok", link: `${base}/invitacion/TOKEN-UNICO` }));
  process.env.MIONG_ROOT_DOMAIN = "miong.test";
  process.env.PLATFORM_HOST = "plataforma.miong.test";
  delete process.env.RESEND_API_KEY;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const tenants = () => db.tenants.filter((t) => t.slug !== "_platform");

describe("validación (no crea nada)", () => {
  for (const [slug, why] of [["admin", "reservado"], ["A", "inválido"], ["con--doble", "inválido"], ["plataforma", "reservado"]] as const) {
    test(`slug ${why} (${slug}) -> error es-AR sin crear nada`, async () => {
      const err = await provisionTenant(actor, { ...input, slug }).catch((e) => e);
      expect(err).toBeInstanceOf(ProvisionError);
      expect(err.message).toMatch(/slug|dirección/i);
      expect(tenants()).toHaveLength(0);
      expect(createUser).not.toHaveBeenCalled();
    });
  }
  test("slug bloqueado por una redirección reciente de otra ONG -> error", async () => {
    db.tenant_slug_redirects.push({ old_slug: "mi-ong", tenant_id: "otra", created_at: new Date().toISOString() });
    await expect(provisionTenant(actor, input)).rejects.toThrow(ProvisionError);
    expect(tenants()).toHaveLength(0);
  });
  test("email del Presidente inválido o alias -> error sin crear nada", async () => {
    await expect(provisionTenant(actor, { ...input, presidentEmail: "no-es-un-mail" })).rejects.toThrow(ProvisionError);
    await expect(provisionTenant(actor, { ...input, presidentEmail: "x@ong.invalid" })).rejects.toThrow(ProvisionError);
    expect(tenants()).toHaveLength(0);
  });
  test("nombre vacío -> error", async () => {
    await expect(provisionTenant(actor, { ...input, name: "  " })).rejects.toThrow(ProvisionError);
  });
  test("slug ya usado por una ONG activa -> error", async () => {
    db.tenants.push({ id: "otra-ong", slug: "mi-ong", name: "Otra", status: "active", status_reason: "motivo" });
    await expect(provisionTenant(actor, input)).rejects.toThrow(/en uso|usad/i);
    expect(createUser).not.toHaveBeenCalled();
  });
});

describe("alta", () => {
  test("alta completa crea las filas esperadas y deja la ONG active", async () => {
    const r = await provisionTenant(actor, input);
    expect(r.status).toBe("active");
    expect(r.steps.every((s) => s.ok)).toBe(true);
    const t = tenants()[0];
    expect(t).toMatchObject({ slug: "mi-ong", name: "Mi ONG", legal_name: "Asociación Mi ONG", cuit: "20-12345678-6", status: "active", plan_id: "plan-piloto" });
    expect(r.tenantId).toBe(t.id);
    expect(db.tenant_branding).toEqual([expect.objectContaining({ tenant_id: t.id, display_name: "Mi ONG", color_primary: expect.stringMatching(/^#[0-9a-f]{6}$/) })]);
    expect((db.business_settings as Row[]).map((s) => s.key).sort()).toEqual(["business_hours", "landing_media", "organization", "site_copy"]);
    expect(db.tenant_counters).toEqual([expect.objectContaining({ tenant_id: t.id, key: "ticket", value: 0 })]);
    expect(db.tenant_limits).toEqual([expect.objectContaining({ tenant_id: t.id, messages_month: null, hard_block: false })]);
    expect(db.tenant_domains).toEqual([expect.objectContaining({ tenant_id: t.id, hostname: "mi-ong.miong.test", kind: "platform", status: "verified", is_primary: true })]);
    expect((db.tenant_domains[0].verified_at as string | null) != null).toBe(true);
    expect(db.tenant_users).toEqual([expect.objectContaining({ tenant_id: t.id, login_email: "ana.presidenta@example.com" })]);
    expect(db.profiles).toEqual([expect.objectContaining({ role: "presidente", full_name: "Ana Presidenta", active: true })]);
    expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ app_metadata: { tenant_id: t.id }, email_confirm: true }));
    expect(rpc).toHaveBeenCalledWith("set_tenant_status", expect.objectContaining({ p_tenant: t.id, p_to: "active" }));
  });

  test("el invite link usa la base de la ONG y no la del host de plataforma ni requestLinkBase", async () => {
    const r = await provisionTenant(actor, input);
    expect(requestLinkBase).not.toHaveBeenCalled();
    const base = createToken.mock.calls[0][4] as string;
    expect(base).toContain("mi-ong.miong.test");
    expect(base).not.toContain("plataforma.miong.test");
    expect(r.inviteLink).toContain("mi-ong.miong.test");
  });

  test("sin RESEND_API_KEY devuelve inviteLink y nada se loguea", async () => {
    const r = await provisionTenant(actor, input);
    expect(r.inviteLink).toMatch(/TOKEN-UNICO/);
    expect(send).not.toHaveBeenCalled();
    const logged = JSON.stringify([console.log, console.info, console.warn, console.error].flatMap((f) => (f as unknown as { mock: { calls: unknown[][] } }).mock.calls));
    expect(logged).not.toContain("TOKEN-UNICO");
    expect(logged).not.toContain("ana.presidenta");
  });

  test("con RESEND_API_KEY manda el mail y no devuelve el enlace", async () => {
    process.env.RESEND_API_KEY = "re_test";
    const r = await provisionTenant(actor, input);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "ana.presidenta@example.com" }));
    expect(r.inviteLink).toBeNull();
  });

  test("el log de auditoría no contiene el email", async () => {
    await provisionTenant(actor, input);
    expect(recordAudit).toHaveBeenCalled();
    expect(JSON.stringify(recordAudit.mock.calls)).not.toMatch(/presidenta|example\.com|@/i);
  });
});

describe("permisos y cachés", () => {
  test("support y readonly no pueden dar de alta: nada se crea ni se audita", async () => {
    for (const role of ["support", "readonly"] as const) {
      await expect(provisionTenant({ ...actor, role }, input)).rejects.toThrow("forbidden");
    }
    expect(tenants()).toHaveLength(0);
    expect(createUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
  test("al activar invalida los cachés de la ONG; si el alta falla, no", async () => {
    const r = await provisionTenant(actor, input);
    expect(invalidateTenantCaches).toHaveBeenCalledWith(r.tenantId);
    invalidateTenantCaches.mockClear();
    db.tenants.length = 1;
    createToken.mockResolvedValueOnce(null);
    await provisionTenant(actor, input);
    expect(invalidateTenantCaches).not.toHaveBeenCalled();
  });
});

describe("falla y reanudación", () => {
  test("falla en el paso 8 deja provisioning, sin Presidente duplicado al reintentar", async () => {
    createToken.mockResolvedValueOnce(null);
    const first = await provisionTenant(actor, input);
    expect(first.status).toBe("provisioning");
    expect(first.steps.find((s) => s.step === "president")?.ok).toBe(false);
    expect(first.steps.find((s) => s.step === "activate")).toBeUndefined();
    expect(tenants()[0].status).toBe("provisioning");
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "tenant.provision.failed", meta: expect.objectContaining({ step: "president" }) }));

    const second = await provisionTenant(actor, input);
    expect(second.status).toBe("active");
    expect(second.inviteLink).toMatch(/TOKEN-UNICO/);
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(db.tenant_users).toHaveLength(1);
    expect(tenants()).toHaveLength(1);
    expect(db.tenant_branding).toHaveLength(1);
    expect(db.business_settings).toHaveLength(4);
  });

  test("provision cortado tras crear el usuario de Auth lo reutiliza en el reintento y no deja huérfano", async () => {
    failInsertOn = "tenant_users"; // se corta justo después de crear el usuario de Auth...
    deleteUser.mockResolvedValueOnce({ error: { message: "caído" } }); // ...y ni siquiera se pudo deshacer
    const first = await provisionTenant(actor, input);
    expect(first.status).toBe("provisioning");
    expect(authUsers.size).toBe(1); // quedó un usuario de Auth sin tenant_users
    const second = await provisionTenant(actor, input);
    expect(second.status).toBe("active");
    expect(createUser).toHaveBeenCalledTimes(1); // no se creó otro
    expect(authUsers.size).toBe(1);
    expect(db.tenant_users).toHaveLength(1);
    expect(db.tenant_users[0].auth_user_id).toBe([...authUsers.keys()][0]);
    expect(db.tenant_users[0].alias_email).toBe([...authUsers.values()][0].email);
  });

  test("un usuario de Auth con ese id pero de otra ONG no se reutiliza", async () => {
    await provisionTenant(actor, input);
    const [id] = [...authUsers.keys()];
    db.tenant_users.length = 0;
    authUsers.get(id)!.app_metadata = { tenant_id: "99999999-9999-4999-8999-999999999999" };
    createToken.mockClear();
    db.tenants[1].status = "provisioning";
    const r = await provisionTenant(actor, input);
    expect(r.status).toBe("provisioning");
    expect(r.steps.find((s) => s.step === "president")?.ok).toBe(false);
  });

  test("falla al crear el usuario de Auth: provisioning, y el reintento reanuda", async () => {
    createUser.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    const first = await provisionTenant(actor, input);
    expect(first.status).toBe("provisioning");
    const second = await provisionTenant(actor, input);
    expect(second.status).toBe("active");
    expect(tenants()).toHaveLength(1);
  });

  test("reintento con el mismo slug y email reanuda sin pisar lo que ya editó la ONG", async () => {
    createToken.mockResolvedValueOnce(null);
    await provisionTenant(actor, input);
    const org = db.business_settings.find((s) => s.key === "organization")!;
    org.value = { editado: true };
    await provisionTenant(actor, input);
    expect(db.business_settings.find((s) => s.key === "organization")!.value).toEqual({ editado: true });
  });

  test("reintento con el mismo slug y OTRO email del Presidente -> error (no secuestra la ONG)", async () => {
    createToken.mockResolvedValueOnce(null);
    await provisionTenant(actor, input);
    const before = createUser.mock.calls.length;
    await expect(provisionTenant(actor, { ...input, presidentEmail: "otra@example.com" })).rejects.toThrow(ProvisionError);
    expect(createUser.mock.calls.length).toBe(before);
    expect(tenants()[0].status).toBe("provisioning");
  });

  test("repetir un alta ya completa con el mismo email es idempotente (sin enlace nuevo)", async () => {
    await provisionTenant(actor, input);
    createToken.mockClear();
    const again = await provisionTenant(actor, input);
    expect(again.status).toBe("active");
    expect(again.inviteLink).toBeNull();
    expect(createToken).not.toHaveBeenCalled();
    expect(createUser).toHaveBeenCalledTimes(1);
  });
});
