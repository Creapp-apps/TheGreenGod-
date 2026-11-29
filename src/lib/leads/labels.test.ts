import { describe, expect, test } from "vitest";
import { channelLabel, displayName, profileName, statusLabel } from "./labels";

describe("labels", () => {
  test("channelLabel null y desconocido → Sin canal", () => {
    expect(channelLabel(null)).toBe("Sin canal");
    expect(channelLabel("zzz")).toBe("Sin canal");
    expect(channelLabel("web")).toBe("Web");
    expect(channelLabel("instagram")).toBe("Instagram");
    expect(channelLabel("messenger")).toBe("Messenger");
    expect(channelLabel("whatsapp")).toBe("WhatsApp");
  });
  test("displayName / profileName fallbacks", () => {
    expect(displayName(null)).toBe("Sin nombre");
    expect(displayName({ display_name: null })).toBe("Sin nombre");
    expect(displayName({ display_name: "Ana" })).toBe("Ana");
    expect(profileName({ full_name: null })).toBe("Sin asignar");
    expect(profileName(null)).toBe("Sin asignar");
    expect(profileName({ full_name: "Seba" })).toBe("Seba");
  });
  test("statusLabel es-AR", () => {
    expect(statusLabel("en_seguimiento")).toBe("En seguimiento");
    expect(statusLabel("socio")).toBe("Socio");
    expect(statusLabel("otro")).toBe("otro");
  });
});
