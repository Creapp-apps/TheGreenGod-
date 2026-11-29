import { describe, expect, it } from "vitest";
import { doctorSchema } from "./doctor-schema";

describe("doctorSchema", () => {
  it("falta full_name → inválido", () => {
    expect(doctorSchema.safeParse({}).success).toBe(false);
    expect(doctorSchema.safeParse({ full_name: "   " }).success).toBe(false);
  });
  it("con full_name → válido", () => {
    expect(doctorSchema.safeParse({ full_name: "Dra. Ana Pérez" }).success).toBe(true);
  });
  it("fee_amount negativo → inválido", () => {
    expect(doctorSchema.safeParse({ full_name: "Ana", fee_amount: -1 }).success).toBe(false);
  });
});
