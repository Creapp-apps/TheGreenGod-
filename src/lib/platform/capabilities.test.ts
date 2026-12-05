import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound(), redirect: vi.fn() }));
const requirePlatformAdmin = vi.fn();
vi.mock("@/lib/platform/auth", () => ({ requirePlatformAdmin: () => requirePlatformAdmin() }));

import { can, CAPABILITIES, requirePlatformCapability, type Capability } from "./capabilities";
import type { PlatformRole } from "./auth";

const TABLE: Record<PlatformRole, Capability[]> = {
  owner: ["tenants:read", "tenants:write", "plans:write", "support:read", "support:invite", "audit:read", "alerts:read", "alerts:resolve"],
  support: ["tenants:read", "support:read", "support:invite", "audit:read", "alerts:read"],
  readonly: ["tenants:read", "audit:read", "alerts:read"],
};

beforeEach(() => {
  notFound.mockClear();
  requirePlatformAdmin.mockReset();
});

describe("can: rol x capacidad", () => {
  for (const role of Object.keys(TABLE) as PlatformRole[]) {
    for (const cap of CAPABILITIES) {
      const expected = TABLE[role].includes(cap);
      test(`${role} ${expected ? "puede" : "no puede"} ${cap}`, () => {
        expect(can(role, cap)).toBe(expected);
      });
    }
  }
  test("un rol desconocido no puede nada", () => {
    expect(can("hacker" as PlatformRole, "tenants:read")).toBe(false);
  });
});

describe("requirePlatformCapability", () => {
  test("con la capacidad devuelve id y rol", async () => {
    requirePlatformAdmin.mockResolvedValue({ id: "u1", role: "support" });
    await expect(requirePlatformCapability("support:invite")).resolves.toEqual({ id: "u1", role: "support" });
    expect(notFound).not.toHaveBeenCalled();
  });
  test("sin la capacidad responde notFound", async () => {
    requirePlatformAdmin.mockResolvedValue({ id: "u1", role: "readonly" });
    await expect(requirePlatformCapability("tenants:write")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });
  test("propaga el redirect de requirePlatformAdmin (sin sesión)", async () => {
    requirePlatformAdmin.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(requirePlatformCapability("tenants:read")).rejects.toThrow("NEXT_REDIRECT");
    expect(notFound).not.toHaveBeenCalled();
  });
});
