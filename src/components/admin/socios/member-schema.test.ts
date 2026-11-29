import { describe, expect, it } from "vitest";
import { memberSchema } from "./member-schema";

const base = { first_name: "Ana", last_name: "Pérez", dni: "30111222" };

describe("memberSchema", () => {
  it("falta dni → inválido", () => {
    expect(memberSchema.safeParse({ first_name: "Ana", last_name: "Pérez" }).success).toBe(false);
  });
  it("nombre+apellido+dni → válido", () => {
    expect(memberSchema.safeParse(base).success).toBe(true);
  });
  it("fee_amount negativo → inválido", () => {
    expect(memberSchema.safeParse({ ...base, fee_amount: -1 }).success).toBe(false);
  });
  it("fee_period fuera de enum → inválido", () => {
    expect(memberSchema.safeParse({ ...base, fee_period: "semanal" }).success).toBe(false);
  });
});
