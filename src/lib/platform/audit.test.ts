import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const insert = vi.fn(async (_row: unknown) => ({ error: null as null | { code: string; message: string } }));
const from = vi.fn((_t: string) => ({ insert }));
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({ from }) }));

import { assertAuditMetaSafe, recordAudit } from "./audit";
import type { SafeMeta } from "./pii";

const actor = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
const TENANT = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  insert.mockClear();
  from.mockClear();
  insert.mockResolvedValue({ error: null });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("recordAudit: PII en el motivo", () => {
  test("rechaza un reason con email, teléfono, token o DNI sin escribir ni devolver el valor", async () => {
    for (const reason of ["pidió ana@example.com", "llamó al 11 5555-1234", "token eyJabcdefghij", "dni 30123456"]) {
      const e = await recordAudit({ actor, action: "x.y", reason }).catch((x: Error) => x);
      expect((e as Error).message).toBe("audit_reason_pii");
    }
    expect(insert).not.toHaveBeenCalled();
  });
  test("acepta un motivo normal", async () => {
    await recordAudit({ actor, action: "x.y", reason: "pedido de la ONG por ticket 123" });
    expect(insert).toHaveBeenCalledTimes(1);
  });
});

describe("recordAudit", () => {
  test("inserta la fila con actor, ONG, acción, motivo, ip y meta", async () => {
    await recordAudit({ actor, tenantId: TENANT, action: "tenant.status.suspended", reason: "falta de pago", ip: "10.0.0.1", meta: { to: "suspended", days: 90, ok: true } });
    expect(from).toHaveBeenCalledWith("platform_audit_log");
    expect(insert).toHaveBeenCalledWith({
      actor_id: actor.id,
      actor_role: "owner",
      tenant_id: TENANT,
      action: "tenant.status.suspended",
      reason: "falta de pago",
      ip: "10.0.0.1",
      meta: { to: "suspended", days: 90, ok: true },
    });
  });

  test("rechaza meta con un email (valor)", async () => {
    await expect(recordAudit({ actor, action: "x.y", meta: { quien: "ana@example.com" } })).rejects.toThrow("audit_meta_pii");
    expect(insert).not.toHaveBeenCalled();
  });
  test("rechaza meta con un teléfono, un token y claves sensibles", async () => {
    for (const meta of <SafeMeta[]>[
      { n: "+54 9 11 5555-1234" },
      { n: "5491155551234" },
      { t: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def" },
      { t: "a".repeat(40) },
      { t: "Bearer abc" },
      { email: "x" },
      { phone: "x" },
      { api_token: "x" },
      { password: "x" },
    ]) {
      await expect(recordAudit({ actor, action: "x.y", meta })).rejects.toThrow("audit_meta_pii");
    }
    expect(insert).not.toHaveBeenCalled();
  });
  test("acepta uuids, slugs y números chicos", () => {
    expect(() => assertAuditMetaSafe({ tenant: TENANT, slug: "mi-ong", count: 12, retention_days: 90, plan: "Piloto" })).not.toThrow();
  });
  test("no loguea el motivo en consola (ni en éxito ni en falla)", async () => {
    await recordAudit({ actor, action: "x.y", reason: "motivo-secreto-123" });
    insert.mockResolvedValueOnce({ error: { code: "XX", message: "boom motivo-secreto-123" } });
    await expect(recordAudit({ actor, action: "x.y", reason: "motivo-secreto-123" })).rejects.toThrow("audit_failed");
    const all = [console.log, console.info, console.warn, console.error].flatMap((f) => (f as unknown as { mock: { calls: unknown[][] } }).mock.calls);
    expect(JSON.stringify(all)).not.toContain("motivo-secreto-123");
  });
  test("acción vacía: error", async () => {
    await expect(recordAudit({ actor, action: "  " })).rejects.toThrow("audit_invalid");
  });
});
