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
const provisionTenant = vi.fn(async (..._a: unknown[]): Promise<unknown> => ({ tenantId: "t", status: "active", inviteLink: null, steps: [] }));
vi.mock("@/lib/platform/provision", () => ({ provisionTenant: (...a: unknown[]) => provisionTenant(...a) }));

import { provisionTenantAction } from "./actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  h.role = "owner";
  provisionTenant.mockClear();
});

describe("provisionTenantAction", () => {
  test.each(["support", "readonly"] as const)("rol %s: notFound antes de tocar datos", async (role) => {
    h.role = role;
    await expect(provisionTenantAction(undefined, form({ slug: "x" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(provisionTenant).not.toHaveBeenCalled();
  });
  test("owner: pasa los datos normalizados y devuelve el resultado por paso", async () => {
    provisionTenant.mockResolvedValueOnce({ tenantId: "t", status: "active", inviteLink: "https://x/inv", steps: [{ step: "tenant", ok: true }] });
    const r = await provisionTenantAction(undefined, form({ slug: " Mi-Ong ", name: "Mi ONG", presidentEmail: "a@b.com", presidentName: "Ana" }));
    expect(r).toMatchObject({ ok: true, result: { inviteLink: "https://x/inv", steps: [{ step: "tenant", ok: true }] } });
    expect(provisionTenant).toHaveBeenCalledWith(expect.objectContaining({ role: "owner" }), expect.objectContaining({ slug: "mi-ong", presidentEmail: "a@b.com" }));
  });
  test("plan inválido o error de validación: mensaje es-AR", async () => {
    expect(await provisionTenantAction(undefined, form({ planId: "no" }))).toEqual({ ok: false, error: "El plan indicado no es válido." });
    provisionTenant.mockRejectedValueOnce(Object.assign(new Error("El nombre es obligatorio."), { name: "ProvisionError" }));
    expect(await provisionTenantAction(undefined, form({ slug: "abc" }))).toEqual({ ok: false, error: "El nombre es obligatorio." });
  });
});
