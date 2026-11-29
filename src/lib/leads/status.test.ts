import { describe, expect, test } from "vitest";
import { canSetLeadStatus } from "./status";

describe("canSetLeadStatus", () => {
  test("permite estados humanos", () => {
    expect(canSetLeadStatus("nuevo", "en_seguimiento", { converted: false })).toBe(true);
    expect(canSetLeadStatus("nuevo", "calificado", { converted: false })).toBe(true);
    expect(canSetLeadStatus("nuevo", "fuera", { converted: false })).toBe(true);
  });
  test("bloquea socio y estados del bot", () => {
    expect(canSetLeadStatus("nuevo", "socio", { converted: false })).toBe(false);
    expect(canSetLeadStatus("nuevo", "calificando", { converted: false })).toBe(false);
    expect(canSetLeadStatus("nuevo", "handoff", { converted: false })).toBe(false);
  });
  test("bloquea status inválido y lead ya convertido", () => {
    expect(canSetLeadStatus("nuevo", "zzz", { converted: false })).toBe(false);
    expect(canSetLeadStatus("socio", "en_seguimiento", { converted: true })).toBe(false);
  });
});
