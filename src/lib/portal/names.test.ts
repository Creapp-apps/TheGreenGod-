import { describe, expect, it } from "vitest";
import { checkName } from "./names";

describe("checkName", () => {
  it("acepta María José y D'Ángelo", () => {
    expect(checkName("María José", "D'Ángelo")).toEqual({ ok: true, first: "María José", last: "D'Ángelo" });
  });
  it("colapsa espacios internos", () => {
    expect(checkName("  Ana   Laura ", " Pérez  ")).toEqual({ ok: true, first: "Ana Laura", last: "Pérez" });
  });
  it("acepta el apóstrofe tipográfico del teclado de iOS y tildes descompuestas", () => {
    expect(checkName("Jose\u0301", "D\u2019Angelo")).toEqual({ ok: true, first: "José", last: "D\u2019Angelo" });
  });
  it("rechaza solo espacios", () => {
    const r = checkName("   ", "Pérez");
    expect(r.ok).toBe(false);
  });
  it("rechaza HTML", () => {
    const r = checkName("<b>x</b>", "Pérez");
    expect(r).toMatchObject({ ok: false, field: "first" });
  });
  it("rechaza 1 y 61 caracteres", () => {
    expect(checkName("A", "Pérez").ok).toBe(false);
    expect(checkName("Ana", "x".repeat(61)).ok).toBe(false);
    expect(checkName("Ana", "x".repeat(60)).ok).toBe(true);
  });
  it("reporta el campo que falla", () => {
    expect(checkName("Ana", "1")).toMatchObject({ ok: false, field: "last" });
    expect(checkName("", "Pérez")).toMatchObject({ ok: false, field: "first" });
  });
});
