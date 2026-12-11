import { describe, it, expect } from "vitest";
import { convertCta } from "./convert-cta";

describe("convertCta", () => {
  it("sin lead_id -> convert igual (se crea la solicitud al enviar, a voluntad del equipo)", () => {
    expect(convertCta({ id: "c1", lead_id: null, converted_member_id: null })).toEqual({ kind: "convert", leadId: null, conversationId: "c1" });
  });
  it("lead sin convertir -> convert", () => {
    expect(convertCta({ id: "c1", lead_id: "l1", converted_member_id: null })).toEqual({ kind: "convert", leadId: "l1", conversationId: "c1" });
  });
  it("convertido -> view", () => {
    expect(convertCta({ id: "c1", lead_id: "l1", converted_member_id: "m1" })).toEqual({ kind: "view", memberId: "m1" });
  });
});
