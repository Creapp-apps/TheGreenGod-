import { describe, expect, it } from "vitest";
import { whatsappUrl } from "./whatsapp";

describe("whatsappUrl", () => {
  it("arma el enlace con solo los dígitos del teléfono y el texto codificado", () => {
    expect(whatsappUrl("+54 9 11 2345-6789", "Hola María\nAlta: $40.000")).toBe(
      "https://api.whatsapp.com/send/?phone=5491123456789&text=Hola%20Mar%C3%ADa%0AAlta%3A%20%2440.000&type=phone_number&app_absent=0",
    );
  });

  it("sin teléfono o con uno demasiado corto no hay enlace", () => {
    expect(whatsappUrl(null, "hola")).toBeNull();
    expect(whatsappUrl("", "hola")).toBeNull();
    expect(whatsappUrl("12345", "hola")).toBeNull();
  });
});
