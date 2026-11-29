import { describe, expect, test } from "vitest";
import { parseLeadFilters } from "./filters";

describe("parseLeadFilters", () => {
  test("defaults: page 1, resto undefined", () => {
    expect(parseLeadFilters({})).toEqual({
      channel: undefined,
      status: undefined,
      classification: undefined,
      assigned: undefined,
      q: undefined,
      page: 1,
    });
  });
  test("page inválida o <1 -> 1; decimal se trunca", () => {
    expect(parseLeadFilters({ page: "abc" }).page).toBe(1);
    expect(parseLeadFilters({ page: "0" }).page).toBe(1);
    expect(parseLeadFilters({ page: "-3" }).page).toBe(1);
    expect(parseLeadFilters({ page: "3" }).page).toBe(3);
    expect(parseLeadFilters({ page: "2.7" }).page).toBe(2);
  });
  test("pasa filtros, trim, vacío -> undefined", () => {
    const f = parseLeadFilters({
      channel: "web",
      status: "nuevo",
      classification: "calificado",
      assigned: "me",
      q: "  juan ",
    });
    expect(f).toMatchObject({ channel: "web", status: "nuevo", classification: "calificado", assigned: "me", q: "juan" });
    expect(parseLeadFilters({ q: "   ", channel: "" }).q).toBeUndefined();
    expect(parseLeadFilters({ channel: "" }).channel).toBeUndefined();
  });
});
