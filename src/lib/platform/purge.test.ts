import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";

const calls: string[] = [];
let tenantRow: Record<string, unknown> | null;
let domains: { hostname: string }[];
let rpcResult: { data: unknown; error: { message: string } | null };
const past = () => new Date(Date.now() - 3600_000).toISOString();

vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    rpc: async (fn: string) => (calls.push(`rpc:${fn}`), rpcResult),
    from: (table: string) => {
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        is: () => b,
        neq: () => b,
        not: () => b,
        lte: () => b,
        order: () => b,
        limit: () => Promise.resolve({ data: [{ id: A }, { id: PLATFORM }], error: null }),
        range: () => Promise.resolve({ data: domains, error: null }),
        delete: () => ({ eq: () => (calls.push(`delete:${table}`), Promise.resolve({ error: null })) }),
        maybeSingle: () => Promise.resolve({ data: tenantRow, error: null }),
      };
      return b;
    },
  }),
}));
const removePrefix = vi.fn(async (bucket: string, _t: string) => (calls.push(`files:${bucket}`), 2));
vi.mock("./storage-admin", () => ({
  TENANT_BUCKETS: ["landing-media", "doctor-photos", "strain-images", "finance-receipts", "org-documents"],
  EXPORTS_BUCKET: "platform-exports",
  removePrefix: (b: string, t: string) => removePrefix(b, t),
}));
const recordAudit = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a) }));
const raiseAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./alerts", () => ({ raiseAlert: (...a: unknown[]) => raiseAlert(...a) }));
vi.mock("./invalidate", () => ({ invalidateTenantCaches: () => calls.push("invalidate") }));
vi.mock("@/lib/domains/service", () => ({ defaultDomainDeps: () => ({ provider: provider }) }));
const providerRemove = vi.fn(async (h: string) => void calls.push(`domain:${h}`));
const provider = { remove: (h: string) => providerRemove(h) };

import { listPurgeableTenantIds, purgeTenant } from "./purge";

beforeEach(() => {
  calls.length = 0;
  tenantRow = { status: "cancelled", purge_after: past(), purged_at: null };
  domains = [{ hostname: "ong.example.org" }];
  rpcResult = { data: { messages: 3, profiles: 2, auth_users: 4 }, error: null };
  removePrefix.mockClear();
  recordAudit.mockClear();
  raiseAlert.mockClear();
  providerRemove.mockReset();
  providerRemove.mockImplementation(async (h: string) => void calls.push(`domain:${h}`));
});

describe("purgeTenant", () => {
  test("hace los pasos en orden y devuelve conteos; audita sin datos personales", async () => {
    const r = await purgeTenant(A);
    expect(r).toEqual({ tables: { messages: 3, profiles: 2 }, files: 12, authUsers: 4, domains: 1 });
    expect(calls).toEqual([
      "domain:ong.example.org",
      "delete:tenant_integrations",
      "files:landing-media",
      "files:doctor-photos",
      "files:strain-images",
      "files:finance-receipts",
      "files:org-documents",
      "files:platform-exports",
      "rpc:purge_tenant_rows",
      "invalidate",
    ]);
    expect(recordAudit).toHaveBeenCalledWith({
      actor: "system",
      tenantId: A,
      action: "tenant.purge",
      meta: { tables: 2, rows: 5, files: 12, auth_users: 4, domains: 1 },
    });
  });

  test("purgeTenant se niega si la ONG no está cancelada o no venció, y no toca nada", async () => {
    const cases: Record<string, unknown>[] = [
      { status: "active", purge_after: null, purged_at: null },
      { status: "suspended", purge_after: null, purged_at: null },
      { status: "cancelled", purge_after: new Date(Date.now() + 86_400_000).toISOString(), purged_at: null },
      { status: "cancelled", purge_after: null, purged_at: null },
      { status: "cancelled", purge_after: past(), purged_at: past() },
    ];
    for (const row of cases) {
      tenantRow = row;
      await expect(purgeTenant(A)).rejects.toThrow("not_purgeable");
    }
    tenantRow = null;
    await expect(purgeTenant(A)).rejects.toThrow("tenant_not_found");
    await expect(purgeTenant(PLATFORM)).rejects.toThrow("platform_tenant");
    await expect(purgeTenant("../x")).rejects.toThrow("tenant_not_found");
    expect(calls).toEqual([]);
    expect(providerRemove).not.toHaveBeenCalled();
    expect(removePrefix).not.toHaveBeenCalled();
  });

  test("purgeTenant repetido tras falla a mitad completa sin error", async () => {
    providerRemove.mockRejectedValueOnce(new Error("proveedor caído"));
    await expect(purgeTenant(A)).rejects.toThrow("proveedor caído");
    expect(calls).not.toContain("rpc:purge_tenant_rows");
    calls.length = 0;
    // falla de storage a mitad
    removePrefix.mockRejectedValueOnce(new Error("storage"));
    await expect(purgeTenant(A)).rejects.toThrow("storage");
    expect(calls).not.toContain("rpc:purge_tenant_rows");
    calls.length = 0;
    // reintento: todos los pasos se repiten (idempotentes) y completa
    removePrefix.mockResolvedValue(0);
    await expect(purgeTenant(A)).resolves.toMatchObject({ files: 0, domains: 1 });
    expect(calls).toContain("rpc:purge_tenant_rows");
  });

  test("si purge_tenant_rows aborta por filas nuevas lanza purge_incomplete y no audita", async () => {
    rpcResult = { data: null, error: { message: "purge_incomplete" } };
    await expect(purgeTenant(A)).rejects.toThrow("purge_incomplete");
    expect(recordAudit).not.toHaveBeenCalled();
  });

  test("si la auditoría falla, la purga igual termina y queda una alerta crítica", async () => {
    recordAudit.mockRejectedValueOnce(new Error("audit_failed"));
    await expect(purgeTenant(A)).resolves.toMatchObject({ authUsers: 4 });
    expect(raiseAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "purge.audit_failed", severity: "critical", tenantId: A }));
  });

  test("un id en mayúsculas se normaliza antes de tocar nada", async () => {
    await purgeTenant(A.toUpperCase());
    expect(removePrefix).toHaveBeenCalledWith("landing-media", A);
  });

  test("si purge_tenant_rows aborta por un administrador de plataforma lanza purge_admin_user", async () => {
    rpcResult = { data: null, error: { message: "purge_admin_user" } };
    await expect(purgeTenant(A)).rejects.toThrow("purge_admin_user");
    expect(recordAudit).not.toHaveBeenCalled();
  });

  test("sin dominios propios no necesita el proveedor", async () => {
    domains = [];
    await purgeTenant(A);
    expect(providerRemove).not.toHaveBeenCalled();
  });
});

describe("listPurgeableTenantIds", () => {
  test("nunca devuelve _platform", async () => {
    expect(await listPurgeableTenantIds()).toEqual([A]);
  });
});
