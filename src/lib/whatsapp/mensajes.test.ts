import { describe, expect, it } from "vitest";
import { mensajePedirDocumentos } from "./mensajes";

describe("mensajePedirDocumentos", () => {
  const m = mensajePedirDocumentos("Sebastian", ["DNI · frente", "DNI · dorso", "Credencial REPROCANN · frente"]);
  it("saluda por el nombre y lista cada documento que falta, uno por línea y con emoji", () => {
    expect(m).toContain("¡Hola Sebastian!");
    expect(m).toContain("📄 DNI · frente\n📄 DNI · dorso\n📄 Credencial REPROCANN · frente");
  });
  it("pide que los manden por ahí, con emojis decorativos", () => {
    expect(m).toContain("¿Me los podés mandar por acá?");
    expect(m).toMatch(/📸/);
    expect(m).toMatch(/💚/);
  });
  it("con un solo documento habla en singular", () => {
    const uno = mensajePedirDocumentos("Ana", ["DNI · frente"]);
    expect(uno).toContain("nos falta este documento");
    expect(uno).toContain("¿Me lo podés mandar por acá?");
  });
  it("sin nombre, saluda sin hueco", () => {
    expect(mensajePedirDocumentos("", ["DNI · frente"])).toContain("¡Hola! ");
  });
});
