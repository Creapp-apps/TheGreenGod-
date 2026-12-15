import { describe, expect, it } from "vitest";
import { parsePrefs, pushKindsFor } from "./kinds";

describe("pushKindsFor", () => {
  it("presidente y administración: chats y turnos", () => {
    for (const r of ["presidente", "administracion"] as const) expect(pushKindsFor(r)).toEqual(["mensaje", "conversacion", "derivacion", "turno", "control", "firma", "pedido", "mcp"]);
  });
  it("médico: solo turnos", () => expect(pushKindsFor("medico")).toEqual(["turno", "control", "mcp"]));
  it("tesorería: solo MCP; paciente: nada", () => {
    expect(pushKindsFor("tesoreria")).toEqual(["mcp"]);
    expect(pushKindsFor("paciente")).toEqual([]);
  });
});

describe("parsePrefs", () => {
  it("solo true explícito activa; lo demás es false", () => {
    expect(parsePrefs({ mensaje: true, turno: "si", derivacion: 1 })).toEqual({ mensaje: true, conversacion: false, derivacion: false, turno: false, firma: false, pedido: false, control: false, mcp: false });
    expect(parsePrefs(null)).toEqual({ mensaje: false, conversacion: false, derivacion: false, turno: false, firma: false, pedido: false, control: false, mcp: false });
  });
  it("pedido: hereda lo de firmas; si se eligió, manda lo elegido", () => {
    expect(parsePrefs({ firma: true }).pedido).toBe(true);
    expect(parsePrefs({ firma: true, pedido: false }).pedido).toBe(false);
  });
  it("firma: los dispositivos anteriores heredan lo de derivaciones; si se eligió, manda lo elegido", () => {
    expect(parsePrefs({ derivacion: true }).firma).toBe(true);
    expect(parsePrefs({ derivacion: true, firma: false }).firma).toBe(false);
    expect(parsePrefs({ derivacion: false }).firma).toBe(false);
  });
});
