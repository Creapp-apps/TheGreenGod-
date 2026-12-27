import { describe, expect, test } from "vitest";
import { esNombrePendiente, nombreDesdeDni, NOMBRE_PENDIENTE } from "./manual";

describe("carga manual", () => {
  test("el nombre provisorio se reconoce (y vacío también)", () => {
    expect(esNombrePendiente(NOMBRE_PENDIENTE)).toBe(true);
    expect(esNombrePendiente("  sin nombre ")).toBe(true);
    expect(esNombrePendiente(null)).toBe(true);
    expect(esNombrePendiente("Ana Pérez")).toBe(false);
  });
  test("el nombre sale del DNI en formato de título; sin los dos datos no se arma", () => {
    expect(nombreDesdeDni("THOMÁS NAHUEL", "GÓMEZ")).toBe("Thomás Nahuel Gómez");
    expect(nombreDesdeDni("Ana", "McDonald")).toBe("Ana McDonald");
    expect(nombreDesdeDni("Ana", "")).toBeNull();
  });
});
