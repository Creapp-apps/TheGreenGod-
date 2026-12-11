import { describe, expect, it } from "vitest";
import { parsePrefs, pushKindsFor } from "./kinds";

describe("pushKindsFor", () => {
  it("presidente y administración: chats y turnos", () => {
    for (const r of ["presidente", "administracion"] as const) expect(pushKindsFor(r)).toEqual(["mensaje", "conversacion", "derivacion", "turno"]);
  });
  it("médico: solo turnos", () => expect(pushKindsFor("medico")).toEqual(["turno"]));
  it("tesorería y paciente: nada", () => {
    expect(pushKindsFor("tesoreria")).toEqual([]);
    expect(pushKindsFor("paciente")).toEqual([]);
  });
});

describe("parsePrefs", () => {
  it("solo true explícito activa; lo demás es false", () => {
    expect(parsePrefs({ mensaje: true, turno: "si", derivacion: 1 })).toEqual({ mensaje: true, conversacion: false, derivacion: false, turno: false });
    expect(parsePrefs(null)).toEqual({ mensaje: false, conversacion: false, derivacion: false, turno: false });
  });
});
