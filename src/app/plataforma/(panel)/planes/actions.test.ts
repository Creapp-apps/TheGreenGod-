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
const upsertPlan = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/admin", () => ({ upsertPlan: (...a: unknown[]) => upsertPlan(...a) }));

import { savePlanAction } from "./actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  h.role = "owner";
  upsertPlan.mockClear();
});

describe("savePlanAction", () => {
  test.each(["support", "readonly"] as const)("rol %s: notFound antes de tocar datos", async (role) => {
    h.role = role;
    await expect(savePlanAction(undefined, form({ name: "Pro" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(upsertPlan).not.toHaveBeenCalled();
  });
  test("valida id, nombre y topes; guarda con topes nulos = sin tope", async () => {
    expect(await savePlanAction(undefined, form({ id: "x", name: "Pro" }))).toMatchObject({ ok: false });
    expect(await savePlanAction(undefined, form({ name: "" }))).toMatchObject({ ok: false });
    expect(await savePlanAction(undefined, form({ name: "Pro", messagesMonth: "-1" }))).toMatchObject({ ok: false });
    expect(upsertPlan).not.toHaveBeenCalled();
    expect(await savePlanAction(undefined, form({ name: "Pro", messagesMonth: "", nluMonth: "50", active: "on" }))).toEqual({ ok: true, message: "Plan creado." });
    expect(upsertPlan).toHaveBeenCalledWith(expect.anything(), { id: undefined, name: "Pro", messagesMonth: null, nluMonth: 50, staffMax: null, membersMax: null, storageMb: null, hardBlock: false, active: true });
  });
});
