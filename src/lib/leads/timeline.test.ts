import { describe, expect, it } from "vitest";
import { describeEvent } from "./timeline";

describe("describeEvent", () => {
  it("status con from/to", () => {
    expect(describeEvent({ kind: "status", data: { from: "nuevo", to: "en_seguimiento" } }).title)
      .toBe("Estado: Nuevo a En seguimiento");
  });
  it("status sin from", () => {
    expect(describeEvent({ kind: "status", data: { to: "fuera" } }).title).toBe("Estado: Fuera");
  });
  it("asignación con nombre, sin nombre y desasignación", () => {
    expect(describeEvent({ kind: "asignacion", data: { assigned_to: "u1" } }, { u1: "Ana" }).title)
      .toBe("Asignado a Ana");
    expect(describeEvent({ kind: "asignacion", data: { assigned_to: "x" } }).title)
      .toBe("Asignado a otro usuario");
    expect(describeEvent({ kind: "asignacion", data: { assigned_to: null } }).title)
      .toBe("Se quitó la asignación");
  });
  it("nota y desconocido", () => {
    expect(describeEvent({ kind: "nota", data: { text: "hola" } })).toEqual({ title: "Nota", body: "hola" });
    expect(describeEvent({ kind: "zzz", data: null }).title).toBe("zzz");
  });
});
