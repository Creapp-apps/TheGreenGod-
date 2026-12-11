import { describe, expect, it } from "vitest";
import { fichaDisposition, fichaFileBase } from "./ficha-nombre";

describe("fichaFileBase", () => {
  it("«Nombre Apellido - Ficha de Socio»", () => {
    expect(fichaFileBase("Nicolás", "Albarracín")).toBe("Nicolás Albarracín - Ficha de Socio");
  });
  it("sin nombre usa el del chat; sin nada, solo «Ficha de Socio»", () => {
    expect(fichaFileBase(undefined, undefined, "Nico")).toBe("Nico - Ficha de Socio");
    expect(fichaFileBase("", "", null)).toBe("Ficha de Socio");
  });
  it("saca caracteres inválidos para un archivo", () => {
    expect(fichaFileBase('A/B:"C"', "D*")).toBe("A B C D - Ficha de Socio");
  });
});

describe("fichaDisposition", () => {
  it("manda UTF-8 y un respaldo ASCII", () => {
    const h = fichaDisposition("attachment", "Nicolás Albarracín - Ficha de Socio");
    expect(h).toContain('filename="Nicolas Albarracin - Ficha de Socio.pdf"');
    expect(h).toContain("filename*=UTF-8''Nicol%C3%A1s%20Albarrac%C3%ADn%20-%20Ficha%20de%20Socio.pdf");
    expect(h.startsWith("attachment;")).toBe(true);
  });
});
