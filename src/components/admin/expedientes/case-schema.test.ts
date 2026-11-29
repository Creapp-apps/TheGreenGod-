import { describe, expect, it } from "vitest";
import { caseSchema } from "./case-schema";

describe("caseSchema", () => {
  it("sin contactId ni datos de contacto → inválido", () => {
    expect(caseSchema.safeParse({}).success).toBe(false);
    expect(caseSchema.safeParse({ email: "  ", phone: "", display_name: "" }).success).toBe(false);
  });
  it("con contactId → válido", () => {
    expect(caseSchema.safeParse({ contactId: "c1" }).success).toBe(true);
  });
  it("con datos de contacto → válido", () => {
    expect(caseSchema.safeParse({ display_name: "Ana Pérez" }).success).toBe(true);
  });
  it("credential_url presente pero no-url → inválido", () => {
    expect(caseSchema.safeParse({ contactId: "c1", credential_url: "no es url" }).success).toBe(false);
    expect(caseSchema.safeParse({ contactId: "c1", credential_url: "javascript:alert(1)" }).success).toBe(false);
  });
  it("credential_url http(s) o vacía → válido", () => {
    expect(caseSchema.safeParse({ contactId: "c1", credential_url: "https://x.com/a" }).success).toBe(true);
    expect(caseSchema.safeParse({ contactId: "c1", credential_url: "" }).success).toBe(true);
  });
});
