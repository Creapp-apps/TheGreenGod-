import { describe, expect, it } from "vitest";
import { groupSlotsByDay, slotDurationMin } from "./booking-slots";

const TZ = "America/Argentina/Buenos_Aires";
describe("slotDurationMin", () => {
  it("deriva minutos", () => {
    expect(slotDurationMin({ starts_at: "2030-01-01T12:00:00Z", ends_at: "2030-01-01T12:20:00Z" })).toBe(20);
  });
  it("0 si inválido", () => {
    expect(slotDurationMin({ starts_at: "x", ends_at: "y" })).toBe(0);
    expect(slotDurationMin({ starts_at: "2030-01-01T12:20:00Z", ends_at: "2030-01-01T12:00:00Z" })).toBe(0);
  });
});
describe("groupSlotsByDay", () => {
  it("agrupa por día local del club y ordena", () => {
    const g = groupSlotsByDay(
      [
        { starts_at: "2030-01-02T12:00:00Z", ends_at: "2030-01-02T12:20:00Z" },
        { starts_at: "2030-01-01T12:20:00Z", ends_at: "2030-01-01T12:40:00Z" },
        { starts_at: "2030-01-01T12:00:00Z", ends_at: "2030-01-01T12:20:00Z" },
        // 01:00Z del 02 = 22:00 local del 01
        { starts_at: "2030-01-02T01:00:00Z", ends_at: "2030-01-02T01:20:00Z" },
      ],
      TZ,
    );
    expect(g.map((d) => d.key)).toEqual(["2030-01-01", "2030-01-02"]);
    expect(g[0].slots.map((s) => s.time)).toEqual(["09:00", "09:20", "22:00"]);
    expect(g[1].slots).toHaveLength(1);
    expect(g[0].label).toMatch(/^Martes/);
  });
  it("vacío", () => expect(groupSlotsByDay([], TZ)).toEqual([]));
});
