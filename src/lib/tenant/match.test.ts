import { describe, expect, test } from "vitest";
import { jwtTenantId, sameTenant } from "./match";

const A = "00000000-0000-4000-8000-00000000000a";

describe("jwtTenantId", () => {
  test("uuid válido → en minúsculas", () => {
    expect(jwtTenantId({ tenant_id: A.toUpperCase() })).toBe(A);
  });
  test("falta, no es string o no es uuid → null", () => {
    for (const m of [undefined, null, {}, { tenant_id: 1 }, { tenant_id: "" }, { tenant_id: "no-uuid" }]) expect(jwtTenantId(m)).toBeNull();
  });
});

describe("sameTenant", () => {
  test("misma ONG sin importar mayúsculas", () => {
    expect(sameTenant(A, A.toUpperCase())).toBe(true);
  });
  test("distinta, o alguno null → false", () => {
    expect(sameTenant(A, "00000000-0000-4000-8000-00000000000b")).toBe(false);
    expect(sameTenant(null, A)).toBe(false);
    expect(sameTenant(A, null)).toBe(false);
    expect(sameTenant(null, null)).toBe(false);
  });
});
