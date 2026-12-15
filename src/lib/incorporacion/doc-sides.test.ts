import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { decideSides, detectSides } from "./doc-sides";

describe("decideSides", () => {
  it("detecta las dos caras en un archivo", () => {
    expect(decideSides({ esDocumento: true, frente: true, dorso: true }, "frente")).toEqual({ ambas: true });
  });
  it("marca la cara equivocada y acepta la correcta", () => {
    expect(decideSides({ esDocumento: true, frente: false, dorso: true }, "frente")).toEqual({ ambas: false, cara: "dorso" });
    expect(decideSides({ esDocumento: true, frente: true, dorso: false }, "frente")).toEqual({ ambas: false });
  });
  it("ante lo que no es el documento o no se ve ninguna cara, no decide nada", () => {
    expect(decideSides({ esDocumento: false, frente: true, dorso: true }, "frente")).toBeNull();
    expect(decideSides({ esDocumento: true, frente: false, dorso: false }, "dorso")).toBeNull();
  });
});

describe("detectSides", () => {
  it("usa el extractor y devuelve null si falla", async () => {
    const ok = await detectSides(new Uint8Array(), "image/png", "credencial", "frente", { extract: async () => ({ esDocumento: true, frente: true, dorso: true }) });
    expect(ok).toEqual({ ambas: true });
    const bad = await detectSides(new Uint8Array(), "image/png", "dni", "frente", { extract: async () => { throw new Error("x"); } });
    expect(bad).toBeNull();
  });
});
