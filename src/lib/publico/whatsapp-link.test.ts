import { describe, expect, it } from "vitest";
import { whatsappChatUrl } from "./whatsapp-link";

describe("whatsappChatUrl", () => {
  it("deja solo dígitos", () => {
    expect(whatsappChatUrl("5491128481641")).toBe("https://wa.me/5491128481641");
    expect(whatsappChatUrl(" +54 9 11 2848-1641 ")).toBe("https://wa.me/5491128481641");
  });
  it("null si falta, vacío o inválido", () => {
    for (const v of [undefined, null, "", "   ", "abc", "123", "1".repeat(16)]) expect(whatsappChatUrl(v)).toBeNull();
  });
});
