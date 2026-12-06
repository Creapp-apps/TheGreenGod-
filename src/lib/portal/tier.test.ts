import { describe, expect, it } from "vitest";
import { pickTier } from "./tier";

const base = { webgl: true, reducedMotion: false };

describe("pickTier", () => {
  it("a con webgl y sin restricciones", () => expect(pickTier(base)).toBe("a"));
  it("b sin webgl", () => expect(pickTier({ ...base, webgl: false })).toBe("b"));
  it("b con reducedMotion", () => expect(pickTier({ ...base, reducedMotion: true })).toBe("b"));
  it("b con 2 GB o 2 núcleos", () => {
    expect(pickTier({ ...base, memoryGb: 2 })).toBe("b");
    expect(pickTier({ ...base, cores: 2 })).toBe("b");
  });
  it("ignora memoria y núcleos indefinidos", () => {
    expect(pickTier({ ...base, memoryGb: undefined, cores: undefined })).toBe("a");
    expect(pickTier({ ...base, memoryGb: 8, cores: 8 })).toBe("a");
  });
});
