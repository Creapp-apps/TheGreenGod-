import { describe, expect, it } from "vitest";
import { buildAlias, isAlias, tenantShort } from "./alias";

const TENANT = "00000000-0000-4000-8000-000000000001";
const USER = "123e4567-e89b-42d3-a456-426614174000";

describe("alias", () => {
  it("tenantShort toma los primeros 12 hex sin guiones", () => {
    expect(tenantShort(TENANT)).toBe("000000000000");
    expect(tenantShort("abcdef01-2345-4000-8000-000000000001")).toBe("abcdef012345");
  });

  it("buildAlias produce u_<uuid>@t-<12hex>.id.miong.invalid", () => {
    expect(buildAlias(TENANT, USER)).toBe(`u_${USER}@t-000000000000.id.miong.invalid`);
  });

  it("isAlias es true solo para el dominio de alias", () => {
    expect(isAlias(buildAlias(TENANT, USER))).toBe(true);
    expect(isAlias("ana@mail.com")).toBe(false);
    expect(isAlias("ana@id.miong.invalid.com")).toBe(false);
    expect(isAlias("u_x@evil.com")).toBe(false);
  });
});
