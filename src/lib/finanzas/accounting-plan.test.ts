import { describe, expect, test } from "vitest";
import { CATEGORY_ACCOUNTING, DEFAULT_PLAN, SUGGESTED_ACCOUNTS, accountingCodeFor } from "./accounting-plan";

describe("plan de cuentas borrador", () => {
  test("los códigos no se repiten", () => {
    const codes = DEFAULT_PLAN.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
  test("toda categoría mapeada apunta a una imputación que existe y es del mismo tipo (o «otro»)", () => {
    for (const [cat, { kind, code }] of Object.entries(CATEGORY_ACCOUNTING)) {
      const acc = DEFAULT_PLAN.find((a) => a.code === code);
      expect(acc, `${cat} → ${code}`).toBeDefined();
      expect(["otro", kind]).toContain(acc!.kind);
    }
  });
  test("accountingCodeFor resuelve por tipo y nombre; desconocida → null", () => {
    expect(accountingCodeFor("ingreso", "Donaciones")).toBe("4.1.04");
    expect(accountingCodeFor("egreso", "Devoluciones")).toBe("9.01");
    expect(accountingCodeFor("ingreso", "Inventada")).toBeNull();
  });
  test("las cajas sugeridas separan MercadoPago digital y de sede", () => {
    const names = SUGGESTED_ACCOUNTS.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(["Efectivo", "BBVA", "MercadoPago digital", "MercadoPago sede"]));
    expect(SUGGESTED_ACCOUNTS.find((a) => a.name === "MercadoPago sede")?.channel).toBe("sede");
    expect(SUGGESTED_ACCOUNTS.find((a) => a.name === "BBVA")?.channel).toBe("digital");
  });
});
