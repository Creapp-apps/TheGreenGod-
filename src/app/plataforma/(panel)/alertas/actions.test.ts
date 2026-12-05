import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ role: "owner" as "owner" | "support" | "readonly" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/platform/capabilities", async () => {
  const { can } = await import("@/lib/platform/capability-table");
  return {
    requirePlatformCapability: vi.fn(async (cap: Parameters<typeof can>[1]) => {
      if (!can(h.role, cap)) throw new Error("NEXT_NOT_FOUND");
      return { id: "11111111-1111-4111-8111-111111111111", role: h.role };
    }),
  };
});
const resolveAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/alerts", () => ({ resolveAlert: (...a: unknown[]) => resolveAlert(...a) }));

import { resolveAlertAction } from "./actions";

const form = (alertId: string) => {
  const f = new FormData();
  f.set("alertId", alertId);
  return f;
};

beforeEach(() => {
  h.role = "owner";
  resolveAlert.mockClear();
});

describe("resolveAlertAction", () => {
  test.each(["support", "readonly"] as const)("rol %s: notFound antes de tocar datos", async (role) => {
    h.role = role;
    await expect(resolveAlertAction(undefined, form("1"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(resolveAlert).not.toHaveBeenCalled();
  });
  test("id inválido: error; id válido: resuelve", async () => {
    for (const bad of ["", "abc", "0", "-1", "1.5"]) expect(await resolveAlertAction(undefined, form(bad))).toMatchObject({ ok: false });
    expect(resolveAlert).not.toHaveBeenCalled();
    expect(await resolveAlertAction(undefined, form("7"))).toEqual({ ok: true });
    expect(resolveAlert).toHaveBeenCalledWith(7, expect.objectContaining({ role: "owner" }));
  });
});
