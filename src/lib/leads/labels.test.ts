import { describe, expect, it } from "vitest";
import { channelLabel, channelOptions } from "./labels";

describe("channelOptions", () => {
  it("incluye asociación para poder filtrarla en el admin", () => {
    expect(channelOptions()).toContain("asociacion");
  });

  it("incluye los canales existentes", () => {
    expect(channelOptions()).toEqual(
      expect.arrayContaining(["web", "instagram", "messenger", "whatsapp"]),
    );
  });
});

describe("channelLabel", () => {
  it("rotula el origen asociación", () => {
    expect(channelLabel("asociacion")).toBe("Asociación");
  });

  it("mantiene los canales existentes", () => {
    expect(channelLabel("web")).toBe("Web");
    expect(channelLabel("whatsapp")).toBe("WhatsApp");
  });

  it("origen nulo cae en 'Sin canal'", () => {
    expect(channelLabel(null)).toBe("Sin canal");
  });
});
