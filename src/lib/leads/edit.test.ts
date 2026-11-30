import { describe, expect, test } from "vitest";
import { leadEditSchema } from "./edit";

describe("leadEditSchema", () => {
  test("vacíos pasan a null y se recorta el texto", () => {
    const r = leadEditSchema.safeParse({ display_name: "  Ana  ", phone: "", email: "", edad: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.display_name).toBe("Ana");
      expect(r.data.phone).toBeNull();
      expect(r.data.email).toBeNull();
      expect(r.data.edad).toBeNull();
    }
  });
  test("edad numérica como string", () => {
    const r = leadEditSchema.safeParse({ edad: "34" });
    expect(r.success && r.data.edad).toBe(34);
  });
  test.each([["abc"], ["-1"], ["200"], ["3.5"]])("rechaza edad %s", (edad) => {
    expect(leadEditSchema.safeParse({ edad }).success).toBe(false);
  });
  test("rechaza email inválido", () => {
    expect(leadEditSchema.safeParse({ email: "no-es-email" }).success).toBe(false);
  });
  test("limita el largo", () => {
    expect(leadEditSchema.safeParse({ diagnostico: "x".repeat(601) }).success).toBe(false);
  });
});
