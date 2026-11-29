import { afterEach, describe, expect, it } from "vitest";
import { prefersReducedMotion } from "./motion";

describe("prefersReducedMotion", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("devuelve true cuando la media query reduce coincide", () => {
    (globalThis as { window?: unknown }).window = {
      matchMedia: () => ({ matches: true }),
    };
    expect(prefersReducedMotion()).toBe(true);
  });

  it("devuelve false cuando no coincide", () => {
    (globalThis as { window?: unknown }).window = {
      matchMedia: () => ({ matches: false }),
    };
    expect(prefersReducedMotion()).toBe(false);
  });

  it("devuelve false en SSR (sin window)", () => {
    expect(prefersReducedMotion()).toBe(false);
  });
});
