import { describe, expect, test } from "vitest";
import { resolveTz, zonedTimeToUtc } from "./zone";

const AR = "America/Argentina/Buenos_Aires";

describe("zonedTimeToUtc", () => {
  test("09:00 ART -> 12:00Z", () => {
    expect(zonedTimeToUtc({ date: "2026-03-02", time: "09:00" }, AR)).toEqual(
      new Date("2026-03-02T12:00:00.000Z"),
    );
  });
  test("medianoche local -> 03:00Z mismo día", () => {
    expect(zonedTimeToUtc({ date: "2026-03-02", time: "00:00" }, AR)).toEqual(
      new Date("2026-03-02T03:00:00.000Z"),
    );
  });
  test("UTC", () => {
    expect(zonedTimeToUtc({ date: "2026-03-02", time: "09:00" }, "UTC")).toEqual(
      new Date("2026-03-02T09:00:00.000Z"),
    );
  });
  test("DST New York (EDT -04 / EST -05)", () => {
    expect(zonedTimeToUtc({ date: "2026-07-01", time: "09:00" }, "America/New_York")).toEqual(
      new Date("2026-07-01T13:00:00.000Z"),
    );
    expect(zonedTimeToUtc({ date: "2026-01-15", time: "09:00" }, "America/New_York")).toEqual(
      new Date("2026-01-15T14:00:00.000Z"),
    );
  });
});

describe("resolveTz", () => {
  test("usa value.tz", () => {
    expect(resolveTz({ tz: "America/New_York" })).toBe("America/New_York");
  });
  test("default AR", () => {
    expect(resolveTz(null)).toBe(AR);
    expect(resolveTz({})).toBe(AR);
    expect(resolveTz({ tz: "" })).toBe(AR);
  });
});

describe("getClubTz con TenantDb", () => {
  test("lee business_hours con el cliente de la ONG recibido (no con la sesión)", async () => {
    const { getClubTz } = await import("./zone");
    const calls: unknown[][] = [];
    const chain = {
      select: (...a: unknown[]) => (calls.push(["select", ...a]), chain),
      eq: (...a: unknown[]) => (calls.push(["eq", ...a]), chain),
      maybeSingle: async () => ({ data: { value: { tz: "America/Montevideo" } }, error: null }),
    };
    const db = { tenantId: "t", mode: "filter", from: (t: string) => (calls.push(["from", t]), chain) };
    expect(await getClubTz(db as never)).toBe("America/Montevideo");
    expect(calls).toContainEqual(["from", "business_settings"]);
    expect(calls).toContainEqual(["eq", "key", "business_hours"]);
  });
});
