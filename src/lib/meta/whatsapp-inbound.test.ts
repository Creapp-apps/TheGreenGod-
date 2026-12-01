import { describe, it, expect } from "vitest";
import { parseWhatsAppMessage } from "./whatsapp-inbound";

describe("parseWhatsAppMessage", () => {
  it("texto", () => {
    expect(parseWhatsAppMessage({ type: "text", text: { body: "hola" } })).toEqual({
      text: "hola", interactiveId: null, mediaType: null,
    });
  });
  it("button_reply", () => {
    expect(
      parseWhatsAppMessage({
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "asociarme", title: "🤝 Quiero asociarme" } },
      }),
    ).toEqual({ text: "🤝 Quiero asociarme", interactiveId: "asociarme", mediaType: null });
  });
  it("list_reply", () => {
    expect(
      parseWhatsAppMessage({
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: "doc:abc", title: "Dra. Pérez" } },
      }),
    ).toEqual({ text: "Dra. Pérez", interactiveId: "doc:abc", mediaType: null });
  });
  it("button de plantilla", () => {
    expect(parseWhatsAppMessage({ type: "button", button: { payload: "x", text: "Sí" } })).toEqual({
      text: "Sí", interactiveId: "x", mediaType: null,
    });
  });
  it("audio", () => {
    expect(parseWhatsAppMessage({ type: "audio" })).toEqual({
      text: null, interactiveId: null, mediaType: "audio",
    });
  });
});
