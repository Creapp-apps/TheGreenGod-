import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Usage = { staff: number; members: number; storage_bytes: number };
let usage: Usage;
let usageError: { message: string } | null;
let limits: { staff_max: number | null; members_max: number | null; storage_mb: number | null; hard_block: boolean } | null;
const rpc = vi.fn(async (..._a: unknown[]) => ({ data: usageError ? null : [usage], error: usageError }));
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: limits, error: null }) }) }) }),
  }),
}));

const raiseTenantAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/alerts", () => ({ raiseTenantAlert: (...a: unknown[]) => raiseTenantAlert(...a) }));

import { assertQuota, checkQuota, getQuotaSummary, invalidateStorageUsage, QuotaError } from "./quotas";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MB = 1024 * 1024;

beforeEach(() => {
  usage = { staff: 0, members: 0, storage_bytes: 0 };
  usageError = null;
  limits = { staff_max: null, members_max: null, storage_mb: null, hard_block: false };
  rpc.mockClear();
  raiseTenantAlert.mockReset().mockResolvedValue(undefined);
  invalidateStorageUsage(T);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("checkQuota", () => {
  test("sin fila de límites no bloquea", async () => {
    limits = null;
    usage.staff = 50;
    expect(await checkQuota(T, "staff")).toEqual({ level: "ok", used: 50, limit: null });
    await expect(assertQuota(T, "staff")).resolves.toBeUndefined();
  });

  test("cupo null no bloquea", async () => {
    limits = { staff_max: null, members_max: 10, storage_mb: null, hard_block: true };
    usage.staff = 999;
    expect((await checkQuota(T, "staff")).level).toBe("ok");
    expect(raiseTenantAlert).not.toHaveBeenCalled();
  });

  test("al 80% devuelve soft y levanta alerta una vez", async () => {
    limits = { staff_max: 10, members_max: null, storage_mb: null, hard_block: true };
    usage.staff = 7; // 7 + 1 = 8 = 80 %
    expect(await checkQuota(T, "staff")).toEqual({ level: "soft", used: 7, limit: 10 });
    expect(raiseTenantAlert).toHaveBeenCalledTimes(1);
    expect(raiseTenantAlert).toHaveBeenCalledWith({ kind: "quota_staff_soft", severity: "warning", tenantId: T, scope: "staff", meta: { used: 7, limit: 10 } });
  });

  test("por debajo del 80% es ok y no avisa", async () => {
    limits = { staff_max: 10, members_max: null, storage_mb: null, hard_block: true };
    usage.staff = 5;
    expect((await checkQuota(T, "staff")).level).toBe("ok");
    expect(raiseTenantAlert).not.toHaveBeenCalled();
  });

  test("en el tope con hard_block lanza QuotaError(cupo_staff)", async () => {
    limits = { staff_max: 5, members_max: null, storage_mb: null, hard_block: true };
    usage.staff = 5;
    const err = await assertQuota(T, "staff").catch((e) => e);
    expect(err).toBeInstanceOf(QuotaError);
    expect(err).toMatchObject({ kind: "staff", code: "cupo_staff" });
    expect(raiseTenantAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "quota_staff_hard", severity: "critical", tenantId: T }));
  });

  test("en el tope sin hard_block solo avisa", async () => {
    limits = { staff_max: 5, members_max: null, storage_mb: null, hard_block: false };
    usage.staff = 5;
    expect((await checkQuota(T, "staff")).level).toBe("soft");
    await expect(assertQuota(T, "staff")).resolves.toBeUndefined();
    expect(raiseTenantAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "quota_staff_soft" }));
  });

  test("socios usa su propio código", async () => {
    limits = { staff_max: null, members_max: 3, storage_mb: null, hard_block: true };
    usage.members = 3;
    await expect(assertQuota(T, "members")).rejects.toMatchObject({ code: "cupo_socios" });
  });

  test("almacenamiento suma el delta del archivo nuevo", async () => {
    limits = { staff_max: null, members_max: null, storage_mb: 10, hard_block: true };
    usage.storage_bytes = 9 * MB;
    expect((await checkQuota(T, "storage", MB / 2)).level).toBe("soft"); // 9,5 MB de 10: ≥ 80 %, entra
    await expect(assertQuota(T, "storage", 2 * MB)).rejects.toMatchObject({ code: "cupo_almacenamiento" });
  });

  test("el uso de almacenamiento se cachea 60 s y se invalida", async () => {
    limits = { staff_max: null, members_max: null, storage_mb: 10, hard_block: true };
    await checkQuota(T, "storage", 1);
    await checkQuota(T, "storage", 1);
    expect(rpc).toHaveBeenCalledTimes(1);
    invalidateStorageUsage(T);
    await checkQuota(T, "storage", 1);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  test("staff y socios no se cachean", async () => {
    limits = { staff_max: 10, members_max: 10, storage_mb: null, hard_block: true };
    await checkQuota(T, "staff");
    await checkQuota(T, "members");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  test("falla abierto si quota_usage falla", async () => {
    usageError = { message: "boom" };
    expect(await checkQuota(T, "staff")).toEqual({ level: "ok", used: 0, limit: null });
    await expect(assertQuota(T, "storage", 5 * MB)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});

describe("getQuotaSummary", () => {
  test("devuelve uso y tope de cada cupo (almacenamiento en bytes)", async () => {
    limits = { staff_max: 5, members_max: null, storage_mb: 2, hard_block: false };
    usage = { staff: 3, members: 40, storage_bytes: 123 };
    expect(await getQuotaSummary(T)).toEqual([
      { kind: "staff", used: 3, limit: 5 },
      { kind: "members", used: 40, limit: null },
      { kind: "storage", used: 123, limit: 2 * MB },
    ]);
  });
});

describe("getQuotaNotices", () => {
  test("avisa al 80 % y al 100 %, sin texto para los cupos holgados o sin tope", async () => {
    limits = { staff_max: 10, members_max: 10, storage_mb: null, hard_block: false };
    usage = { staff: 8, members: 10, storage_bytes: 0 };
    const { getQuotaNotices } = await import("./quotas");
    const n = await getQuotaNotices(T);
    expect(n.map((x) => [x.kind, x.full])).toEqual([["staff", false], ["members", true]]);
    expect(n[1].text).toBe("Llegaste al cupo de socios de tu plan. Pedí una ampliación a MiONG.");
  });
  test("falla abierto: sin datos, lista vacía", async () => {
    usageError = { message: "boom" };
    const { getQuotaNotices } = await import("./quotas");
    expect(await getQuotaNotices(T)).toEqual([]);
  });
});
