import { describe, expect, test } from "vitest";
import { safeNext, validateNewPassword } from "./safe-next";

describe("safeNext", () => {
  test("acepta rutas internas", () => {
    expect(safeNext("/auth/definir-clave")).toBe("/auth/definir-clave");
    expect(safeNext("/admin?x=1")).toBe("/admin?x=1");
  });
  test("rechaza lo que sale del sitio", () => {
    for (const bad of ["https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/ /evil.com", "javascript:alert(1)", "", null, undefined]) {
      expect(safeNext(bad as string | null | undefined)).toBe("/auth/definir-clave");
    }
  });
});

describe("validateNewPassword", () => {
  test("largo mínimo 10", () => {
    expect(validateNewPassword("corta", "corta")).toBe("corta");
    expect(validateNewPassword("unaclavelarga1", "unaclavelarga1")).toBeNull();
  });
  test("deben coincidir", () => {
    expect(validateNewPassword("unaclavelarga1", "otraclavelarga")).toBe("no_coincide");
  });
});
