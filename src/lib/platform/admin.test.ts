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
let planRow: unknown = { id: "p1", name: "Pro", messages_month: 1000, nlu_month: 500, hard_block: true };
let members: Array<{ auth_user_id: string; disabled_at: string | null }> = [];

function builder(table: string) {
  const st: { op: string; payload?: unknown } = { op: "select" };
  const result = () => {
    if (st.op === "upsert" || st.op === "update" || st.op === "insert") {
      upserts.push({ table, row: st.payload });
      return { data: null, error: null };
    }
    if (table === "tenants") return { data: tenantRow, error: null };
    if (table === "plans") return { data: planRow, error: null };
    if (table === "tenant_users") return { data: members, error: null };
    return { data: null, error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: () => b,
    neq: () => b,
    is: () => b,
    order: () => b,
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
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a) }));
const invalidateTenantCaches = vi.fn((_id: string) => {
  calls.push("invalidate");
});
vi.mock("./invalidate", () => ({ invalidateTenantCaches: (id: string) => invalidateTenantCaches(id) }));
vi.mock("@/lib/usage/usage", () => ({ getUsageSummary: vi.fn(async () => []) }));

import { assignPlan, changeTenantStatus, setTenantLimitsOverride } from "./admin";

beforeEach(() => {
  calls.length = 0;
  upserts.length = 0;
  rpc.mockClear();
  rpc.mockResolvedValue({ error: null });
  updateUserById.mockClear();
  recordAudit.mockClear();
  recordAudit.mockImplementation(async () => {
    calls.push("audit");
  });
  invalidateTenantCaches.mockClear();
  tenantRow = { id: T, slug: "mi-ong", status: "active" };
  members = [
    { auth_user_id: "u1", disabled_at: null },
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
  });

  test("un usuario que no se pudo bloquear no frena a los demás ni al cambio", async () => {
    updateUserById.mockRejectedValueOnce(new Error("boom"));
    await expect(changeTenantStatus(actor, T, "suspended", "x")).resolves.toBeUndefined();
    expect(updateUserById).toHaveBeenCalledTimes(2);
  });
});

describe("assignPlan y límites", () => {
  test("assignPlan copia los topes del plan a tenant_limits y fija plan_id", async () => {
    await assignPlan(actor, T, "p1");
    const limits = upserts.find((u) => u.table === "tenant_limits");
    expect(limits?.row).toEqual({ tenant_id: T, messages_month: 1000, nlu_month: 500, hard_block: true });
    expect(upserts.find((u) => u.table === "tenants")?.row).toEqual({ plan_id: "p1" });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "tenant.plan.assign", tenantId: T }));
    expect(invalidateTenantCaches).toHaveBeenCalledWith(T);
  });
  test("assignPlan con un plan inexistente o inactivo falla sin tocar nada", async () => {
    planRow = null;
    await expect(assignPlan(actor, T, "nope")).rejects.toThrow("plan_not_found");
    expect(upserts).toHaveLength(0);
    planRow = { id: "p1", name: "Pro", messages_month: 1000, nlu_month: 500, hard_block: true };
  });
  test("setTenantLimitsOverride valida y audita", async () => {
    await setTenantLimitsOverride(actor, T, { messagesMonth: 5, nluMonth: null, hardBlock: false });
    expect(upserts.find((u) => u.table === "tenant_limits")?.row).toEqual({ tenant_id: T, messages_month: 5, nlu_month: null, hard_block: false });
    await expect(setTenantLimitsOverride(actor, T, { messagesMonth: -1, nluMonth: null, hardBlock: false })).rejects.toThrow("limits_invalid");
  });
  test("no se puede operar _platform", async () => {
    await expect(assignPlan(actor, PLATFORM, "p1")).rejects.toThrow("platform_tenant");
  });
});
