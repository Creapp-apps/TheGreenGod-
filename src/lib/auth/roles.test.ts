import { describe, expect, test } from "vitest";
import { hasRole } from "./roles";

describe("hasRole", () => {
  test("hasRole jerárquico", () => {
    expect(hasRole({ role: "admin" }, "agente")).toBe(true);
    expect(hasRole({ role: "admin" }, "admin")).toBe(true);
    expect(hasRole({ role: "agente" }, "agente")).toBe(true);
    expect(hasRole({ role: "agente" }, "admin")).toBe(false);
  });

  test("sin perfil no tiene rol", () => {
    expect(hasRole(null, "agente")).toBe(false);
    expect(hasRole(undefined, "agente")).toBe(false);
  });
});
