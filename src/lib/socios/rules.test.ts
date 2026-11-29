import { describe, it, expect } from "vitest";
import { normalizeDni, canConvertLead } from "./rules";

describe("normalizeDni", () => {
  it("saca puntos y espacios", () => {
    expect(normalizeDni("12.345.678")).toBe("12345678");
    expect(normalizeDni(" 12 345 678 ")).toBe("12345678");
  });
});

describe("canConvertLead", () => {
  it("true si no fue convertido", () => {
    expect(canConvertLead({ status: "handoff", converted_member_id: null })).toBe(true);
  });
  it("false si ya tiene socio", () => {
    expect(canConvertLead({ status: "handoff", converted_member_id: "x" })).toBe(false);
  });
});
