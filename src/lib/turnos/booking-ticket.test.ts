import { describe, expect, it } from "vitest";
import { signTicket, verifyTicket } from "./booking-ticket";

describe("booking ticket", () => {
  const T = "11111111-1111-4111-8111-111111111111";
  const A = "22222222-2222-4222-8222-222222222222";
  it("firma y verifica", () => expect(verifyTicket(T, signTicket(T, A))).toBe(true));
  it("no sirve para otro turno ni otra ONG", () => {
    const t = signTicket(T, A);
    expect(verifyTicket(T, { ...t, id: "33333333-3333-4333-8333-333333333333" })).toBe(false);
    expect(verifyTicket("44444444-4444-4444-8444-444444444444", t)).toBe(false);
  });
  it("rechaza formas raras", () => {
    expect(verifyTicket(T, {})).toBe(false);
    expect(verifyTicket(T, { id: A, sig: 5 })).toBe(false);
    expect(verifyTicket(T, { id: A, sig: "x" })).toBe(false);
  });
});
