import { describe, expect, it } from "vitest";
import { nextNumero } from "./legajo-numero";

describe("N° de legajo automático", () => {
  it("empieza en 0001", () => expect(nextNumero([])).toBe("0001"));
  it("sigue al más alto, con 4 cifras", () => expect(nextNumero(["0007", "0012", null, "0003"])).toBe("0013"));
  it("ignora lo que no es un número de hasta 4 cifras", () => expect(nextNumero(["A-15", "12345", "0002"])).toBe("0003"));
  it("acepta números cargados a mano sin ceros", () => expect(nextNumero(["9"])).toBe("0010"));
});
