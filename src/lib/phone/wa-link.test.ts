import { describe, expect, it } from "vitest";
import { waMeUrl, waNumber } from "./wa-link";

describe("waNumber", () => {
  it.each([
    ["+5491167497341", "5491167497341"],
    ["5491167497341", "5491167497341"],
    ["1167497341", "5491167497341"],
    ["011 6749-7341", "5491167497341"],
    ["011 15 6749-7341", "5491167497341"],
    ["11 15 6749 7341", "5491167497341"],
    ["0341 15 555 1234", "5493415551234"],
    ["+54 11 6749-7341", "5491167497341"], // sin el 9 de móvil
    ["+598 99 123 456", "59899123456"], // otro país
  ])("%s -> %s", (i, o) => expect(waNumber(i)).toBe(o));

  it.each([[null], [undefined], [""], ["abc"], ["123"], ["+54 11 12"], ["99999999999999999999"]])("%s -> null", (i) =>
    expect(waNumber(i as string | null | undefined)).toBeNull(),
  );
});

describe("waMeUrl", () => {
  it("arma el enlace, con el texto codificado si se pasa", () => {
    expect(waMeUrl("1167497341")).toBe("https://wa.me/5491167497341");
    expect(waMeUrl("1167497341", "Hola Gabi, ¿retomamos?")).toBe("https://api.whatsapp.com/send/?phone=5491167497341&text=Hola%20Gabi%2C%20%C2%BFretomamos%3F&type=phone_number&app_absent=0");
    // wa.me corrompe los emojis del texto (los vuelve «�»); api.whatsapp.com los respeta, por eso con texto se usa ese.
    expect(waMeUrl("1167497341", "Hola 👋💚")).toContain("text=Hola%20%F0%9F%91%8B%F0%9F%92%9A&");
  });
  it("sin teléfono utilizable: null", () => expect(waMeUrl("sin datos")).toBeNull());
});
