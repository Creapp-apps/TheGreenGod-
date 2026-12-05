import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";
const actor = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };

const calls: string[] = [];
const rpc = vi.fn(async (..._a: unknown[]) => ({ error: null as null | { message: string; code?: string } }));
const updateUserById = vi.fn(async (..._a: unknown[]) => ({ error: null }));
const upserts: Array<{ table: string; row: unknown }> = [];
let tenantRow: unknown = { id: T, slug: "mi-ong", status: "active" };
let planRow: unknown = { id: "p1", name: "Pro", messages_month: 1000, nlu_month: 500, hard_block: true, staff_max: 5, members_max: 200, storage_mb: 1024 };
let members: Array<{ auth_user_id: string; disabled_at: string | null; login_email?: string }> = [];
let presidents: Array<{ id: string }> = [];
const send = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
vi.mock("@/lib/mail/mailer", () => ({ getMailer: () => ({ send: (...a: unknown[]) => send(...a) }) }));

const ranges: Array<[number, number]> = [];
function builder(table: string) {
  const st: { op: string; payload?: unknown; range?: [number, number] } = { op: "select" };
  const result = () => {
    if (st.op === "upsert" || st.op === "update" || st.op === "insert") {
      upserts.push({ table, row: st.payload });
      return { data: null, error: null };
    }
    if (table === "tenants") return { data: tenantRow, error: null };
    if (table === "profiles") return { data: presidents, error: null };
    if (table === "plans") return { data: planRow, error: null };
    if (table === "tenant_users") return { data: st.range ? members.slice(st.range[0], st.range[1] + 1) : members, error: null };
    return { data: null, error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: () => b,
    neq: () => b,
    in: () => b,
    is: () => b,
    order: () => b,
    range: (a: number, z: number) => ((st.range = [a, z]), ranges.push([a, z]), b),
    upsert: (p: unknown) => ((st.op = "upsert"), (st.payload = p), b),
    update: (p: unknown) => ((st.op = "update"), (st.payload = p), b),
    insert: (p: unknown) => ((st.op = "insert"), (st.payload = p), b),
    maybeSingle: () => Promise.resolve(result()),
    single: () => Promise.resolve(result()),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej),
  };
  return b;
}
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    rpc: (...a: unknown[]) => {
      calls.push("rpc");
      return rpc(...a);
    },
    from: (t: string) => builder(t),
    auth: { admin: { updateUserById: (...a: unknown[]) => (calls.push("ban"), updateUserById(...a)) } },
  }),
}));
const recordAudit = vi.fn(async (..._a: unknown[]) => {
  calls.push("audit");
});
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a), assertAuditReasonSafe: () => {} }));
const invalidateTenantCaches = vi.fn((_id: string) => {
  calls.push("invalidate");
});
vi.mock("./invalidate", () => ({ invalidateTenantCaches: (id: string) => invalidateTenantCaches(id) }));
vi.mock("@/lib/usage/usage", () => ({ getUsageSummary: vi.fn(async () => []) }));

const raiseAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./alerts", () => ({ raiseAlert: (...a: unknown[]) => raiseAlert(...a) }));

import { assignPlan, changeTenantStatus, resyncTenantBans, setTenantLimitsOverride, upsertPlan } from "./admin";

beforeEach(() => {
  calls.length = 0;
  upserts.length = 0;
  ranges.length = 0;
  raiseAlert.mockClear();
  updateUserById.mockReset();
  updateUserById.mockResolvedValue({ error: null });
  rpc.mockClear();
  rpc.mockResolvedValue({ error: null });
  updateUserById.mockClear();
  recordAudit.mockClear();
  recordAudit.mockImplementation(async () => {
    calls.push("audit");
  });
  invalidateTenantCaches.mockClear();
  send.mockClear();
  send.mockResolvedValue({ ok: true });
  presidents = [{ id: "u1" }];
  tenantRow = { id: T, slug: "mi-ong", status: "active", name: "Mi ONG" };
  members = [
    { auth_user_id: "u1", disabled_at: null, login_email: "presi@ong.test" },
    { auth_user_id: "u2", disabled_at: "2026-01-01" },
  ];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("changeTenantStatus", () => {
  test("llama a set_tenant_status, luego audita, luego invalida cachés, y revoca sesiones al suspender", async () => {
    await changeTenantStatus(actor, T, "suspended", "falta de pago");
    expect(rpc).toHaveBeenCalledWith("set_tenant_status", { p_tenant: T, p_to: "suspended", p_reason: "falta de pago", p_retention_days: 90 });
    expect(calls.indexOf("rpc")).toBeLessThan(calls.indexOf("audit"));
    expect(calls.indexOf("audit")).toBeLessThan(calls.indexOf("invalidate"));
    expect(calls.indexOf("invalidate")).toBeLessThan(calls.indexOf("ban"));
    expect(invalidateTenantCaches).toHaveBeenCalledWith(T);
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ actor, tenantId: T, action: "tenant.status.suspended", reason: "falta de pago" }));
    // revoca a todos los usuarios de la ONG (también al ya deshabilitado: queda baneado igual)
    expect(updateUserById.mock.calls.map((c) => c[0])).toEqual(["u1", "u2"]);
    expect(updateUserById.mock.calls[0][1]).toEqual({ ban_duration: "876000h" });
  });

  test("avisa al Presidente al suspender y al cancelar, sin el motivo interno", async () => {
    await changeTenantStatus(actor, T, "suspended", "MOTIVO-INTERNO-SECRETO falta de pago");
    expect(send).toHaveBeenCalledTimes(1);
    const m = send.mock.calls[0][0] as { to: string; subject: string; text: string; html: string };
    expect(m.to).toBe("presi@ong.test");
    expect(`${m.subject}${m.text}${m.html}`).not.toMatch(/MOTIVO-INTERNO|falta de pago/);
    expect(m.subject).toContain("Mi ONG");
    await changeTenantStatus(actor, T, "cancelled", "baja interna", 30);
    expect(send).toHaveBeenCalledTimes(2);
    expect(String((send.mock.calls[1][0] as { text: string }).text)).not.toContain("baja interna");
  });

  test("reactivar no manda aviso; si el correo falla o lanza, el cambio de estado sigue bien", async () => {
    tenantRow = { id: T, slug: "mi-ong", status: "suspended", name: "Mi ONG" };
    await changeTenantStatus(actor, T, "active", "pagó");
    expect(send).not.toHaveBeenCalled();
    send.mockRejectedValue(new Error("resend caído"));
    await expect(changeTenantStatus(actor, T, "suspended", "x")).resolves.toBeUndefined();
    send.mockResolvedValue({ ok: false });
    await expect(changeTenantStatus(actor, T, "suspended", "x")).resolves.toBeUndefined();
    expect(invalidateTenantCaches).toHaveBeenCalled();
  });

  test("cancelar pasa la retención y también revoca", async () => {
    await changeTenantStatus(actor, T, "cancelled", "baja", 30);
    expect(rpc).toHaveBeenCalledWith("set_tenant_status", { p_tenant: T, p_to: "cancelled", p_reason: "baja", p_retention_days: 30 });
    expect(updateUserById).toHaveBeenCalled();
  });

  test("reactivar no revoca y desbloquea solo a quienes no estaban deshabilitados por la ONG", async () => {
    tenantRow = { id: T, slug: "mi-ong", status: "suspended" };
    await changeTenantStatus(actor, T, "active", "pagó");
    expect(updateUserById.mock.calls).toEqual([["u1", { ban_duration: "none" }]]);
  });

  test("si set_tenant_status lanza no se audita éxito ni se invalidan cachés", async () => {
    rpc.mockResolvedValue({ error: { message: "invalid_transition", code: "P0001" } });
    await expect(changeTenantStatus(actor, T, "suspended", "x")).rejects.toThrow();
    expect(recordAudit).not.toHaveBeenCalled();
    expect(invalidateTenantCaches).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  test("setTenantLimitsOverride audita los tres cupos y rechaza negativos o decimales", async () => {
    await setTenantLimitsOverride(actor, T, { messagesMonth: null, nluMonth: null, hardBlock: true, staffMax: 3, membersMax: null, storageMb: 50 });
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "tenant.limits.override", tenantId: T, meta: expect.objectContaining({ staff_max: 3, members_max: "sin tope", storage_mb: 50 }) }),
    );
    for (const bad of [{ staffMax: -1 }, { membersMax: 1.5 }, { storageMb: -5 }]) {
      upserts.length = 0;
      await expect(setTenantLimitsOverride(actor, T, { messagesMonth: null, nluMonth: null, hardBlock: false, staffMax: null, membersMax: null, storageMb: null, ...bad })).rejects.toThrow("limits_invalid");
      expect(upserts).toHaveLength(0);
    }
  });
  test("no se puede operar _platform", async () => {
    await expect(changeTenantStatus(actor, PLATFORM, "suspended", "x")).rejects.toThrow("platform_tenant");
    expect(rpc).not.toHaveBeenCalled();
  });

  test("exige motivo", async () => {
    await expect(changeTenantStatus(actor, T, "suspended", "  ")).rejects.toThrow("reason_required");
    expect(rpc).not.toHaveBeenCalled();
  });

  test("si la auditoría falla igual invalida cachés y propaga el error", async () => {
    recordAudit.mockRejectedValue(new Error("audit_failed"));
    await expect(changeTenantStatus(actor, T, "suspended", "x")).rejects.toThrow("audit_failed");
    expect(invalidateTenantCaches).toHaveBeenCalledWith(T);
    expect(updateUserById).toHaveBeenCalledTimes(2); // la auditoría caída no deja a los usuarios sin bloquear
  });

  test("un usuario que no se pudo bloquear no frena a los demás ni al cambio", async () => {
    updateUserById.mockRejectedValueOnce(new Error("boom"));
    await expect(changeTenantStatus(actor, T, "suspended", "x")).resolves.toBeUndefined();
    expect(updateUserById).toHaveBeenCalledTimes(2);
  });
});

describe("bloqueo de usuarios", () => {
  test("pagina tenant_users de a 1000 con range", async () => {
    members = Array.from({ length: 2500 }, (_, i) => ({ auth_user_id: `u${i}`, disabled_at: null }));
    await changeTenantStatus(actor, T, "suspended", "x");
    expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(updateUserById).toHaveBeenCalledTimes(2500);
  });
  test("si algún bloqueo falla levanta una alerta crítica por ONG y día, sin cortar el cambio", async () => {
    updateUserById.mockResolvedValueOnce({ error: { message: "x" } } as never);
    await expect(changeTenantStatus(actor, T, "suspended", "x")).resolves.toBeUndefined();
    expect(raiseAlert).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "auth.ban_sync", severity: "critical", tenantId: T, dedupeKey: expect.stringMatching(new RegExp(`^ban:${T}:\\d{4}-\\d{2}-\\d{2}$`)), meta: expect.objectContaining({ failed: 1 }) }),
    );
  });
  test("sin fallos no hay alerta", async () => {
    await changeTenantStatus(actor, T, "suspended", "x");
    expect(raiseAlert).not.toHaveBeenCalled();
  });
  test("resyncTenantBans: ONG suspendida bloquea a todos; activa desbloquea salvo disabled_at; idempotente", async () => {
    tenantRow = { id: T, slug: "mi-ong", status: "suspended" };
    await resyncTenantBans(actor, T);
    expect(updateUserById.mock.calls.map((c) => [c[0], (c[1] as { ban_duration: string }).ban_duration])).toEqual([["u1", "876000h"], ["u2", "876000h"]]);
    updateUserById.mockClear();
    tenantRow = { id: T, slug: "mi-ong", status: "active" };
    await resyncTenantBans(actor, T);
    expect(updateUserById.mock.calls).toEqual([["u1", { ban_duration: "none" }]]);
    expect(rpc).not.toHaveBeenCalled();
  });
  test("resyncTenantBans no toca ONG en provisioning ni _platform", async () => {
    tenantRow = { id: T, slug: "mi-ong", status: "provisioning" };
    await resyncTenantBans(actor, T);
    expect(updateUserById).not.toHaveBeenCalled();
    await expect(resyncTenantBans(actor, PLATFORM)).rejects.toThrow("platform_tenant");
  });
});

describe("el servicio exige la capacidad (support no puede escribir)", () => {
  const support = { id: actor.id, role: "support" as const };
  const calls2 = async (f: () => Promise<unknown>) => {
    await expect(f()).rejects.toThrow("forbidden");
    expect(rpc).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
    expect(upserts).toHaveLength(0);
    expect(updateUserById).not.toHaveBeenCalled();
  };
  test("resyncTenantBans", () => calls2(() => resyncTenantBans(support, T)));
  test("changeTenantStatus", () => calls2(() => changeTenantStatus(support, T, "suspended", "x")));
  test("assignPlan", () => calls2(() => assignPlan(support, T, "p1")));
  test("setTenantLimitsOverride", () => calls2(() => setTenantLimitsOverride(support, T, { messagesMonth: 1, nluMonth: 1, hardBlock: false, staffMax: null, membersMax: null, storageMb: null })));
  test("upsertPlan", () => calls2(() => upsertPlan(support, { name: "X", messagesMonth: 1, nluMonth: 1, hardBlock: false, staffMax: null, membersMax: null, storageMb: null })));
  test("readonly tampoco", () => calls2(() => changeTenantStatus({ ...support, role: "readonly" }, T, "active", "x")));
});

describe("upsertPlan: cupos", () => {
  const plan = { name: "Piloto", messagesMonth: null, nluMonth: null, hardBlock: false, staffMax: 5, membersMax: 200, storageMb: 1024 };
  test("upsertPlan guarda cupos y los audita", async () => {
    await upsertPlan(actor, { ...plan, id: "p1" });
    expect(upserts.find((u) => u.table === "plans")?.row).toMatchObject({ staff_max: 5, members_max: 200, storage_mb: 1024 });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "plan.update", meta: expect.objectContaining({ staff_max: 5, members_max: 200, storage_mb: 1024 }) }));
  });
  test("upsertPlan rechaza cupos negativos o decimales sin guardar", async () => {
    for (const bad of [{ staffMax: -1 }, { membersMax: 2.5 }, { storageMb: 2 ** 31 }]) {
      upserts.length = 0;
      await expect(upsertPlan(actor, { ...plan, ...bad })).rejects.toThrow("plan_invalid");
      expect(upserts).toHaveLength(0);
    }
  });
});

describe("assignPlan y límites", () => {
  test("assignPlan copia los topes del plan a tenant_limits y fija plan_id", async () => {
    await assignPlan(actor, T, "p1");
    const limits = upserts.find((u) => u.table === "tenant_limits");
    expect(limits?.row).toEqual({ tenant_id: T, messages_month: 1000, nlu_month: 500, hard_block: true, staff_max: 5, members_max: 200, storage_mb: 1024 });
    expect(upserts.find((u) => u.table === "tenants")?.row).toEqual({ plan_id: "p1" });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "tenant.plan.assign", tenantId: T }));
    expect(invalidateTenantCaches).toHaveBeenCalledWith(T);
  });
  test("assignPlan con un plan inexistente o inactivo falla sin tocar nada", async () => {
    planRow = null;
    await expect(assignPlan(actor, T, "nope")).rejects.toThrow("plan_not_found");
    expect(upserts).toHaveLength(0);
    planRow = { id: "p1", name: "Pro", messages_month: 1000, nlu_month: 500, hard_block: true, staff_max: 5, members_max: 200, storage_mb: 1024 };
  });
  test("setTenantLimitsOverride valida y audita", async () => {
    await setTenantLimitsOverride(actor, T, { messagesMonth: 5, nluMonth: null, hardBlock: false, staffMax: 3, membersMax: null, storageMb: 50 });
    expect(upserts.find((u) => u.table === "tenant_limits")?.row).toEqual({
      tenant_id: T,
      messages_month: 5,
      nlu_month: null,
      hard_block: false,
      staff_max: 3,
      members_max: null,
      storage_mb: 50,
    });
    await expect(setTenantLimitsOverride(actor, T, { messagesMonth: -1, nluMonth: null, hardBlock: false, staffMax: null, membersMax: null, storageMb: null })).rejects.toThrow("limits_invalid");
  });
  test("setTenantLimitsOverride audita los tres cupos y rechaza negativos o decimales", async () => {
    await setTenantLimitsOverride(actor, T, { messagesMonth: null, nluMonth: null, hardBlock: true, staffMax: 3, membersMax: null, storageMb: 50 });
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "tenant.limits.override", tenantId: T, meta: expect.objectContaining({ staff_max: 3, members_max: "sin tope", storage_mb: 50 }) }),
    );
    for (const bad of [{ staffMax: -1 }, { membersMax: 1.5 }, { storageMb: -5 }]) {
      upserts.length = 0;
      await expect(setTenantLimitsOverride(actor, T, { messagesMonth: null, nluMonth: null, hardBlock: false, staffMax: null, membersMax: null, storageMb: null, ...bad })).rejects.toThrow("limits_invalid");
      expect(upserts).toHaveLength(0);
    }
  });
  test("no se puede operar _platform", async () => {
    await expect(assignPlan(actor, PLATFORM, "p1")).rejects.toThrow("platform_tenant");
  });
});
