import { describe, it, expect } from "vitest";
import {
  parseNombre,
  parseApellido,
  parseFechaNacimiento,
  parseDni,
  parseEmail,
  parseTelefono,
  parseCodigoVinculacion,
  parseNumeroTramite,
  parseTexto,
} from "./validators";

const NOW = new Date(2026, 11, 1, 12); // 1/12/2026, hora local

describe("parseNombre / parseApellido", () => {
  it("acepta y recorta", () => {
    expect(parseNombre("  María José ")).toEqual({ ok: true, value: "María José" });
    expect(parseApellido("Pérez")).toEqual({ ok: true, value: "Pérez" });
  });
  it("rechaza vacío, dígitos y largo > 80", () => {
    expect(parseNombre("  ").ok).toBe(false);
    expect(parseNombre("Juan3").ok).toBe(false);
    expect(parseApellido("a".repeat(81)).ok).toBe(false);
    expect(parseApellido("a".repeat(80)).ok).toBe(true);
  });
});

describe("parseFechaNacimiento", () => {
  it("año de 2 dígitos y formatos", () => {
    expect(parseFechaNacimiento("15/3/90", NOW)).toEqual({ ok: true, value: { iso: "1990-03-15", edad: 36 } });
    expect(parseFechaNacimiento("15-03-1990", NOW)).toMatchObject({ ok: true, value: { iso: "1990-03-15" } });
    expect(parseFechaNacimiento("15.03.1990", NOW)).toMatchObject({ ok: true, value: { iso: "1990-03-15" } });
    expect(parseFechaNacimiento("1990-03-15", NOW)).toMatchObject({ ok: true, value: { iso: "1990-03-15" } });
    expect(parseFechaNacimiento("1/1/05", NOW)).toMatchObject({ ok: true, value: { iso: "2005-01-01", edad: 21 } });
  });
  it("pivote nunca futuro", () => {
    expect(parseFechaNacimiento("1/1/26", NOW)).toMatchObject({ ok: true, value: { iso: "2026-01-01", edad: 0 } });
    expect(parseFechaNacimiento("1/1/27", NOW)).toMatchObject({ ok: true, value: { iso: "1927-01-01", edad: 99 } });
  });
  it("edad calendario-correcta", () => {
    expect(parseFechaNacimiento("2/12/1990", NOW)).toMatchObject({ ok: true, value: { edad: 35 } });
    expect(parseFechaNacimiento("1/12/1990", NOW)).toMatchObject({ ok: true, value: { edad: 36 } });
  });
  it("rechaza inválidas con mensaje DD/MM/AAAA", () => {
    for (const s of ["31/02/1990", "15/03/2030", "hola", "15/03/1900", "", "29/02/2023"]) {
      const r = parseFechaNacimiento(s, NOW);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("DD/MM/AAAA");
    }
  });
  it("29/02 bisiesto ok", () => {
    expect(parseFechaNacimiento("29/02/2000", NOW).ok).toBe(true);
  });
});

describe("parseDni", () => {
  it("tolera puntos y espacios", () => {
    expect(parseDni("30.123.456")).toEqual({ ok: true, value: "30123456" });
    expect(parseDni(" 9 876 543 ")).toEqual({ ok: true, value: "9876543" });
  });
  it("rechaza", () => {
    expect(parseDni("123456").ok).toBe(false);
    expect(parseDni("123456789").ok).toBe(false);
    expect(parseDni("12a45678").ok).toBe(false);
  });
});

describe("parseEmail", () => {
  it("valida", () => {
    expect(parseEmail(" A@b.com ")).toEqual({ ok: true, value: "a@b.com" });
    expect(parseEmail("no-es-mail").ok).toBe(false);
    expect(parseEmail("a@b").ok).toBe(false);
  });
  it("aplica el mismo criterio que zod (lo que la página de firma acepta)", () => {
    expect(parseEmail("juan@gmail.com.").ok).toBe(false);
    expect(parseEmail("josé@correo.com").ok).toBe(false);
    expect(parseEmail("juan..perez@gmail.com").ok).toBe(false);
    expect(parseEmail("juan.perez+bot@gmail.com")).toEqual({ ok: true, value: "juan.perez+bot@gmail.com" });
  });
});

describe("parseTelefono", () => {
  it("8-15 dígitos", () => {
    expect(parseTelefono("+54 9 11 5555-1234")).toEqual({ ok: true, value: "5491155551234" });
    expect(parseTelefono("1234567").ok).toBe(false);
    expect(parseTelefono("1".repeat(16)).ok).toBe(false);
    expect(parseTelefono("hola").ok).toBe(false);
  });
});

describe("parseCodigoVinculacion", () => {
  it("13 alfanuméricos", () => {
    expect(parseCodigoVinculacion("geQaSJR596596")).toEqual({ ok: true, value: "geQaSJR596596" });
    expect(parseCodigoVinculacion("geQaSJR59659").ok).toBe(false);
    expect(parseCodigoVinculacion("geQaSJR5965966").ok).toBe(false);
    expect(parseCodigoVinculacion("geQaSJR59659-").ok).toBe(false);
  });
});

describe("parseNumeroTramite", () => {
  it("6 dígitos", () => {
    expect(parseNumeroTramite("12345").ok).toBe(false);
    expect(parseNumeroTramite("123456")).toEqual({ ok: true, value: "123456" });
    expect(parseNumeroTramite("12345a").ok).toBe(false);
  });
});

describe("parseTexto", () => {
  it("límite y vacío", () => {
    expect(parseTexto("x".repeat(601), 600, "diagnóstico").ok).toBe(false);
    expect(parseTexto("x".repeat(600), 600, "diagnóstico").ok).toBe(true);
    const r = parseTexto("  ", 80, "localidad");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("localidad");
  });
});
