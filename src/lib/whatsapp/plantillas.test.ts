import { describe, expect, it } from "vitest";
import { parsePlantillas, primerNombre, renderPlantilla } from "./plantillas";

describe("parsePlantillas", () => {
  it("sin nada guardado: lista vacía", () => {
    expect(parsePlantillas(undefined)).toEqual([]);
    expect(parsePlantillas("x")).toEqual([]);
  });
  it("conserva las válidas en orden y descarta las que no tienen título o texto", () => {
    const v = [{ id: "a", titulo: "Uno", texto: "Hola" }, { id: "b", titulo: "", texto: "x" }, { id: "c", titulo: "Tres", texto: "  " }, null, { id: "d", titulo: "Cuatro", texto: "Chau" }];
    expect(parsePlantillas(v).map((p) => p.id)).toEqual(["a", "d"]);
  });
  it("sin id, lo arma del lugar para no repetir claves", () => {
    expect(parsePlantillas([{ titulo: "Uno", texto: "a" }, { titulo: "Dos", texto: "b" }]).map((p) => p.id)).toEqual(["p1", "p2"]);
  });
});

describe("primerNombre", () => {
  it("toma el primer nombre de un nombre completo", () => {
    expect(primerNombre("Juan Sebastián Maza")).toBe("Juan");
    expect(primerNombre("  ana ")).toBe("ana");
    expect(primerNombre(null)).toBe("");
  });
});

describe("renderPlantilla", () => {
  it("reemplaza [NOMBRE] (en cualquier mayúscula) por el primer nombre", () => {
    expect(renderPlantilla("¡Hola [NOMBRE]! Todo bien. [nombre], gracias", "Juan Maza")).toBe("¡Hola Juan! Todo bien. Juan, gracias");
  });
  it("sin nombre, quita el marcador y el espacio que lo acompañaba", () => {
    expect(renderPlantilla("¡Hola [NOMBRE]! Te escribimos", "")).toBe("¡Hola! Te escribimos");
    expect(renderPlantilla("¡Hola [NOMBRE]! Te escribimos", null)).toBe("¡Hola! Te escribimos");
  });
  it("un texto sin marcadores queda igual", () => {
    expect(renderPlantilla("Mensaje fijo 💚", "Ana")).toBe("Mensaje fijo 💚");
  });
});
