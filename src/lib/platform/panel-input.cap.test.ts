import { describe, expect, test } from "vitest";
import { capOf } from "./panel-input";

describe("capOf: tope int4", () => {
  test("acepta hasta 2147483647 y rechaza 2**31", () => {
    expect(capOf("2147483647")).toBe(2147483647);
    expect(capOf(String(2 ** 31))).toBeNaN();
    expect(capOf("")).toBeNull();
  });
});
