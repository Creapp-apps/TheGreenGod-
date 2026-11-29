import { describe, expect, it } from "vitest";
import { channelLabel } from "./labels";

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
