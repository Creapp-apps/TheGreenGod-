import { describe, expect, it } from "vitest";
import { phoneVariants } from "./twin";

describe("phoneVariants", () => {
  it("con y sin «+»", () => expect(phoneVariants("5491153773417")).toEqual(["5491153773417", "+5491153773417"]));
  it("limpia formato", () => expect(phoneVariants("+54 9 11 5377-3417")).toEqual(["5491153773417", "+5491153773417"]));
  it("sin número usable: vacío", () => {
    expect(phoneVariants(null)).toEqual([]);
    expect(phoneVariants("123")).toEqual([]);
  });
});
