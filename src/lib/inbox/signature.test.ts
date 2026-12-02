import { describe, expect, it } from "vitest";
import { friendlySendError, withSignature } from "./signature";
import { displayContactName } from "./items";

describe("withSignature", () => {
  it("antepone la firma", () => expect(withSignature("Ana", "hola")).toBe("Ana: hola"));
  it("sin firma deja el texto", () => expect(withSignature("  ", "hola")).toBe("hola"));
  it("limpia saltos de línea y dos puntos", () => expect(withSignature("A\nn:a", "x")).toBe("A n a: x"));
});

describe("friendlySendError", () => {
  it("traduce API access blocked", () => expect(friendlySendError("API access blocked.")).toMatch(/Meta bloqueó/));
  it("deja otros errores", () => expect(friendlySendError("boom")).toBe("boom"));
});

describe("displayContactName", () => {
  const base = { channel: "instagram", external_id: "123", contact_name: null, contact_handle: null };
  it("usa @usuario en Instagram", () => expect(displayContactName({ ...base, contact_handle: "pepe" })).toBe("@pepe"));
  it("prefiere el nombre", () => expect(displayContactName({ ...base, contact_name: "Pepe", contact_handle: "pepe" })).toBe("Pepe"));
  it("cae al ID", () => expect(displayContactName(base)).toBe("123"));
});
