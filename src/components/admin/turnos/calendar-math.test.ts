import { describe, expect, test } from "vitest";
import {
  blockPosition,
  daysBetween,
  gridHours,
  isValidDate,
  layoutOverlaps,
  minutesOfDay,
  parseView,
  shiftAnchor,
  visibleRange,
} from "./calendar-math";

const TZ = "America/Argentina/Buenos_Aires";
// 12:00 y 12:30 locales (UTC-3) = 15:00 y 15:30 UTC
const appt = (s: string, e: string) => ({ starts_at: s, ends_at: e });

describe("parseView", () => {
  test("default semana", () => {
    expect(parseView("x")).toBe("semana");
    expect(parseView(undefined)).toBe("semana");
    expect(parseView("mes")).toBe("mes");
  });
});

describe("visibleRange", () => {
  test("semana lunes a domingo", () => {
    expect(visibleRange("semana", "2026-12-03")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
  });
  test("dia y 3dias", () => {
    expect(visibleRange("dia", "2026-12-03")).toEqual({ from: "2026-12-03", to: "2026-12-03" });
    expect(visibleRange("3dias", "2026-12-03")).toEqual({ from: "2026-12-03", to: "2026-12-05" });
  });
  test("mes con grilla completa", () => {
    expect(visibleRange("mes", "2026-12-03")).toEqual({ from: "2026-11-30", to: "2027-01-03" });
  });
});

describe("shiftAnchor", () => {
  test("avanza según la vista", () => {
    expect(shiftAnchor("semana", "2026-12-03", 1)).toBe("2026-12-10");
    expect(shiftAnchor("mes", "2026-12-03", -1)).toBe("2026-11-01");
    expect(shiftAnchor("3dias", "2026-12-03", 1)).toBe("2026-12-06");
    expect(shiftAnchor("dia", "2026-12-03", -1)).toBe("2026-12-02");
  });
});

describe("daysBetween", () => {
  test("inclusivo", () => {
    expect(daysBetween("2026-12-30", "2027-01-01")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });
});

describe("minutesOfDay", () => {
  test("usa la zona del club", () => {
    expect(minutesOfDay("2026-12-03T15:30:00Z", TZ)).toBe(750);
  });
});

describe("blockPosition", () => {
  const grid = { startHour: 8, endHour: 20 };
  test("posición normal", () => {
    expect(blockPosition(appt("2026-12-03T15:00:00Z", "2026-12-03T15:30:00Z"), "2026-12-03", TZ, grid, 80)).toEqual({
      top: 320,
      height: 40,
    });
  });
  test("recorta al fin de la grilla", () => {
    // 19:30–21:00 local
    expect(blockPosition(appt("2026-12-03T22:30:00Z", "2026-12-04T00:00:00Z"), "2026-12-03", TZ, grid, 80)).toEqual({
      top: 920,
      height: 40,
    });
  });
  test("otro día => null", () => {
    expect(blockPosition(appt("2026-12-03T15:00:00Z", "2026-12-03T15:30:00Z"), "2026-12-04", TZ, grid, 80)).toBeNull();
  });
});

describe("gridHours", () => {
  test("ensancha y default", () => {
    expect(gridHours([appt("2026-12-03T09:30:00Z", "2026-12-03T10:00:00Z")], TZ)).toEqual({ startHour: 6, endHour: 20 });
    expect(gridHours([], TZ)).toEqual({ startHour: 8, endHour: 20 });
  });
});

describe("layoutOverlaps", () => {
  test("solapados lado a lado", () => {
    const a = appt("2026-12-03T15:00:00Z", "2026-12-03T16:00:00Z");
    const b = appt("2026-12-03T15:30:00Z", "2026-12-03T16:30:00Z");
    const out = layoutOverlaps([a, b]);
    expect(out.map((o) => [o.col, o.cols])).toEqual([
      [0, 2],
      [1, 2],
    ]);
  });
  test("no solapados", () => {
    const a = appt("2026-12-03T15:00:00Z", "2026-12-03T15:30:00Z");
    const b = appt("2026-12-03T15:30:00Z", "2026-12-03T16:00:00Z");
    expect(layoutOverlaps([a, b]).map((o) => o.cols)).toEqual([1, 1]);
  });
});

describe("isValidDate", () => {
  test("rechaza fechas imposibles", () => {
    expect(isValidDate("2026-12-03")).toBe(true);
    expect(isValidDate("2026-13-01")).toBe(false);
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate(undefined)).toBe(false);
  });
});
