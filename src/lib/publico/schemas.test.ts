import { describe, expect, it } from "vitest";
import { leadFormSchema, publicBookingSchema } from "./schemas";

describe("leadFormSchema", () => {
  const base = { nombre: "Ana", email: "ana@mail.com", consentimiento: true };
  it("válido", () => expect(leadFormSchema.safeParse(base).success).toBe(true));
  it("sin consentimiento", () =>
    expect(leadFormSchema.safeParse({ ...base, consentimiento: false }).success).toBe(false));
  it("sin consentimiento (faltante)", () =>
    expect(leadFormSchema.safeParse({ nombre: "Ana", email: "ana@mail.com" }).success).toBe(false));
  it("sin teléfono ni email", () =>
    expect(leadFormSchema.safeParse({ nombre: "Ana", consentimiento: true }).success).toBe(false));
});

describe("publicBookingSchema", () => {
  const base = {
    nombre: "Ana",
    dni: "30111222",
    telefono: "1155550000",
    email: "ana@mail.com",
    consentimiento: true,
    doctorId: "11111111-1111-4111-8111-111111111111",
    startsAt: "2026-12-01T13:00:00.000Z",
    durationMin: 30,
  };
  it("válido", () => expect(publicBookingSchema.safeParse(base).success).toBe(true));
  it("sin dni", () => {
    const rest: Partial<typeof base> = { ...base };
    delete rest.dni;
    expect(publicBookingSchema.safeParse(rest).success).toBe(false);
  });
});
