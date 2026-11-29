import { describe, it, expect } from "vitest";
import { convertCta } from "./convert-cta";

describe("convertCta", () => {
  it("sin lead_id -> none", () => {
    expect(convertCta({ lead_id: null, converted_member_id: null })).toEqual({ kind: "none" });
  });
  it("lead sin convertir -> convert", () => {
    expect(convertCta({ lead_id: "l1", converted_member_id: null })).toEqual({ kind: "convert", leadId: "l1" });
  });
  it("lead convertido -> view", () => {
    expect(convertCta({ lead_id: "l1", converted_member_id: "m1" })).toEqual({ kind: "view", memberId: "m1" });
  });
});
