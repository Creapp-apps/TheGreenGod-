import { describe, expect, test } from "vitest";
import { splitAddress } from "./address-split";

describe("splitAddress", () => {
  test("calle y número", () => expect(splitAddress("Gregorio araoz de Lamadrid 410")).toEqual({ calle: "Gregorio araoz de Lamadrid", altura: "410" }));
  test("el número pegado a la calle no cuenta como altura", () => expect(splitAddress("Pasaje1 3072")).toEqual({ calle: "Pasaje1", altura: "3072" }));
  test("calle con número adentro: la altura es el último", () => expect(splitAddress("Av. 9 de Julio 1234")).toEqual({ calle: "Av. 9 de Julio", altura: "1234" }));
  test("con piso y departamento", () => expect(splitAddress("Cabildo 430 piso 2 depto B")).toEqual({ calle: "Cabildo", altura: "430", piso: "2", depto: "B" }));
  test("con piso solo", () => expect(splitAddress("Cabildo 430, piso 7")).toEqual({ calle: "Cabildo", altura: "430", piso: "7" }));
  test("si sobra texto que no se entiende, no adivina", () => expect(splitAddress("Rawson 3593, Trelew")).toEqual({}));
  test("sin número", () => expect(splitAddress("Barrio Centro")).toEqual({}));
  test("solo un número", () => expect(splitAddress("410")).toEqual({}));
  test("manzana o lote no es altura", () => expect(splitAddress("Barrio Norte manzana 4")).toEqual({}));
  test("vacío o null", () => {
    expect(splitAddress("")).toEqual({});
    expect(splitAddress(null)).toEqual({});
  });
});
