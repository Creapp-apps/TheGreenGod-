import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const SESSION_TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const h = vi.hoisted(() => ({ deny: false, order: [] as string[] }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    h.order.push(`perm:${p}`);
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "pa", role: "presidente", tenantId: SESSION_TENANT };
  }),
}));
const setSupportEnabled = vi.fn(async (..._a: unknown[]) => void h.order.push("service"));
const revokeSupportGrant = vi.fn(async (..._a: unknown[]) => void h.order.push("service"));
vi.mock("@/lib/platform/support", () => ({
  setSupportEnabled: (...a: unknown[]) => setSupportEnabled(...a),
  revokeSupportGrant: (...a: unknown[]) => revokeSupportGrant(...a),
}));

import { revokeSupportGrantAction, setSupportEnabledAction } from "./actions";
import { requirePermission } from "@/lib/auth/roles";

beforeEach(() => {
  h.deny = false;
  h.order = [];
  for (const m of [setSupportEnabled, revokeSupportGrant, vi.mocked(requirePermission)]) m.mockClear();
});

describe("Ajustes → Soporte: acciones", () => {
  test("sin el permiso `soporte` se rechaza antes de tocar la base", async () => {
    h.deny = true;
    await expect(setSupportEnabledAction(true)).rejects.toThrow("NEXT_REDIRECT");
    await expect(revokeSupportGrantAction("x")).rejects.toThrow("NEXT_REDIRECT");
    expect(setSupportEnabled).not.toHaveBeenCalled();
    expect(revokeSupportGrant).not.toHaveBeenCalled();
  });

  test("pide requirePermission('soporte') primero y toma el tenantId y el usuario de la sesión", async () => {
    expect(await setSupportEnabledAction(true)).toEqual({ ok: true });
    expect(vi.mocked(requirePermission)).toHaveBeenCalledWith("soporte");
    expect(h.order[0]).toBe("perm:soporte");
    expect(setSupportEnabled).toHaveBeenCalledWith(SESSION_TENANT, true, "pa");
    // un tenantId ajeno colado en el argumento no existe para la action
    await (revokeSupportGrantAction as unknown as (...a: unknown[]) => Promise<unknown>)("33333333-3333-4333-8333-333333333333", OTHER);
    expect(revokeSupportGrant).toHaveBeenCalledWith({ kind: "ong", userId: "pa" }, SESSION_TENANT, "33333333-3333-4333-8333-333333333333");
  });

  test("valor no booleano: error sin tocar la base; acceso ajeno o ya revocado: no_encontrado", async () => {
    expect(await setSupportEnabledAction("true" as never)).toMatchObject({ ok: false });
    expect(setSupportEnabled).not.toHaveBeenCalled();
    revokeSupportGrant.mockRejectedValueOnce(Object.assign(new Error("x"), { name: "SupportError" }));
    expect(await revokeSupportGrantAction("33333333-3333-4333-8333-333333333333")).toEqual({ ok: false, error: "no_encontrado" });
  });
});
