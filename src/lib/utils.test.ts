import { describe, expect, test } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  test("cn merge clases", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
  });
});
