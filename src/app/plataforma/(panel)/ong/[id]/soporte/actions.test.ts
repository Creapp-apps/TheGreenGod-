import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const G = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const h = vi.hoisted(() => ({ role: "owner" as "owner" | "support" | "readonly" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock("@/lib/platform/capabilities", async () => {
  const { can } = await import("@/lib/platform/capability-table");
  return {
    requirePlatformCapability: vi.fn(async (cap: Parameters<typeof can>[1]) => {
      if (!can(h.role, cap)) throw new Error("NEXT_NOT_FOUND");
      return { id: "11111111-1111-4111-8111-111111111111", role: h.role };
    }),
  };
});
const requestSupportGrant = vi.fn(async (..._a: unknown[]) => ({ grantId: G, expiresAt: "2030-01-01T00:00:00Z" }));
const revokeSupportGrant = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/support", () => ({
  requestSupportGrant: (...a: unknown[]) => requestSupportGrant(...a),
  revokeSupportGrant: (...a: unknown[]) => revokeSupportGrant(...a),
}));

import { requestSupportGrantAction, revokeSupportGrantPanelAction } from "./actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  h.role = "owner";
  requestSupportGrant.mockClear();
  revokeSupportGrant.mockClear();
});

describe("acciones de soporte del panel", () => {
  test("readonly: notFound antes de tocar datos", async () => {
    h.role = "readonly";
    await expect(requestSupportGrantAction(undefined, form({ tenantId: T }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(revokeSupportGrantPanelAction(undefined, form({ tenantId: T, grantId: G }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(requestSupportGrant).not.toHaveBeenCalled();
    expect(revokeSupportGrant).not.toHaveBeenCalled();
  });
  test("support puede pedir: pasa motivo y minutos y va al diagnóstico", async () => {
    h.role = "support";
    await expect(requestSupportGrantAction(undefined, form({ tenantId: T, reason: "ayuda con la integración", minutes: "30" }))).rejects.toThrow(`NEXT_REDIRECT;/plataforma/ong/${T}/soporte?acceso=${G}`);
    expect(requestSupportGrant).toHaveBeenCalledWith(expect.objectContaining({ role: "support" }), T, "ayuda con la integración", 30);
  });
  test("tenantId inválido y errores del servicio: mensaje es-AR", async () => {
    expect(await requestSupportGrantAction(undefined, form({ tenantId: "no" }))).toEqual({ ok: false, error: "La ONG indicada no es válida." });
    expect(await revokeSupportGrantPanelAction(undefined, form({ tenantId: T, grantId: "no" }))).toMatchObject({ ok: false });
    requestSupportGrant.mockRejectedValueOnce(Object.assign(new Error("La ONG no habilitó el acceso de soporte."), { name: "SupportError" }));
    expect(await requestSupportGrantAction(undefined, form({ tenantId: T, reason: "x", minutes: "30" }))).toEqual({ ok: false, error: "La ONG no habilitó el acceso de soporte." });
  });
});
