import { describe, it, expect } from "vitest";
import {
  parseNombreCompleto,
  parseFechaNacimiento,
  parseDni,
  parseEmail,
  parseTelefono,
  parseCodigoVinculacion,
  parseTexto,
} from "./validators";

const NOW = new Date(2026, 11, 1, 12); // 1/12/2026, hora local

describe("parseNombreCompleto", () => {
  const val = (s: string) => {
    const r = parseNombreCompleto(s);
    if (!r.ok) throw new Error("esperaba ok");
    return r.value;
  };
  it("separa nombre y apellido (apellido = última palabra)", () => {
    expect(val("Juan Pérez")).toEqual({ nombre: "Juan", apellido: "Pérez" });
    expect(val("Ana María Pérez")).toEqual({ nombre: "Ana María", apellido: "Pérez" });
    expect(val("Juan Carlos de la Vega")).toEqual({ nombre: "Juan Carlos", apellido: "de la Vega" });
  });
  it("apellidos compuestos: las partículas pegadas al apellido van con él", () => {
    expect(val("Juan de la Vega")).toEqual({ nombre: "Juan", apellido: "de la Vega" });
    expect(val("Carlos van der Berg")).toEqual({ nombre: "Carlos", apellido: "van der Berg" });
    expect(val("Ana María del Carmen Santos")).toEqual({ nombre: "Ana María del Carmen", apellido: "Santos" });
    expect(val("María de los Ángeles Pérez")).toEqual({ nombre: "María de los Ángeles", apellido: "Pérez" });
    expect(val("Pedro DÉ la Torre")).toEqual({ nombre: "Pedro", apellido: "DÉ la Torre" });
  });
  it("guarda: el nombre conserva al menos una palabra", () => {
    expect(val("de la Vega")).toEqual({ nombre: "de la", apellido: "Vega" });
  });
  it("normaliza: NFC, guiones unicode, apóstrofes, NBSP y punto final", () => {
    expect(val("Ana O\u2019Brien")).toEqual({ nombre: "Ana", apellido: "O'Brien" });
    expect(val("Ana O\u02BCBrien")).toEqual({ nombre: "Ana", apellido: "O'Brien" });
    expect(val("José\u2013Luis Núñez")).toEqual({ nombre: "José-Luis", apellido: "Núñez" });
    expect(val("Ana\u00A0\u00A0Pérez .")).toEqual({ nombre: "Ana", apellido: "Pérez" });
    expect(val("Ana Pérez.")).toEqual({ nombre: "Ana", apellido: "Pérez" });
    expect(val("Ana Pérez,")).toEqual({ nombre: "Ana", apellido: "Pérez" });
    const nfd = val("Ana Nu\u0301n\u0303ez");
    expect(nfd.apellido).toBe("Núñez".normalize("NFC"));
    expect(nfd.apellido.length).toBe(5);
  });
  it("rechaza palabras sin letras y puntos internos", () => {
    for (const bad of ["Ana -", "Ana '", "Ana --", "Ana - Pérez", "Ana P. Pérez", "Dr. Ana Pérez", "Ana P."]) {
      const r = parseNombreCompleto(bad);
      expect(r.ok, bad).toBe(false);
    }
  });
  it("mensajes distintos: caracteres inválidos vs demasiado largo", () => {
    const sym = parseNombreCompleto("Ana P3rez");
    const largo = parseNombreCompleto(`Ana ${"a".repeat(81)}`);
    if (sym.ok || largo.ok) throw new Error("esperaba error");
    expect(sym.error).not.toContain("80");
    expect(largo.error).toContain("80");
    expect(sym.error).not.toBe(largo.error);
  });
  it("recorta y colapsa espacios", () => {
    expect(val("  Ana   María \n Pérez ")).toEqual({ nombre: "Ana María", apellido: "Pérez" });
  });
  it("acepta guiones, apóstrofes, tildes, ñ y ü", () => {
    expect(val("José-Luis Núñez")).toEqual({ nombre: "José-Luis", apellido: "Núñez" });
    expect(val("Ñandú O'Brien")).toEqual({ nombre: "Ñandú", apellido: "O'Brien" });
    expect(val("Güemes Pingüino")).toEqual({ nombre: "Güemes", apellido: "Pingüino" });
  });
  it("una sola palabra o vacío: pide nombre y apellido juntos", () => {
    const msg = "Necesitamos tu nombre y apellido juntos. Escribilo completo, por favor.";
    expect(parseNombreCompleto("María")).toEqual({ ok: false, error: msg });
    expect(parseNombreCompleto("   ")).toEqual({ ok: false, error: msg });
  });
  it("rechaza dígitos y símbolos con un error distinto", () => {
    for (const bad of ["Juan3 Pérez", "Ana P3rez", "Ana @Pérez", "Ana Pérez!", "Ana_Pérez Gómez", "Ana. Pérez", "Ana 😀 Pérez"]) {
      const r = parseNombreCompleto(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.error).toContain("letras");
    }
  });
  it("cada parte <= 80 caracteres", () => {
    expect(parseNombreCompleto(`Ana ${"a".repeat(81)}`).ok).toBe(false);
    expect(parseNombreCompleto(`Ana ${"a".repeat(80)}`).ok).toBe(true);
    expect(parseNombreCompleto(`${"a ".repeat(41)}Pérez`).ok).toBe(false);
    expect(parseNombreCompleto(`${"a".repeat(80)} Pérez`).ok).toBe(true);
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
    expect(parseFechaNacimiento("1/1/26", NOW)).toMatchObject({ ok: false }); // 2026: no es futura, pero es menor de edad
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
  it("solo mayores de 18, sin excepción: el día que cumple 18 pasa, el anterior no", () => {
    const hoy = `${NOW.getDate()}/${NOW.getMonth() + 1}/${NOW.getFullYear() - 18}`;
    const manana = `${NOW.getDate() + 1}/${NOW.getMonth() + 1}/${NOW.getFullYear() - 18}`;
    expect(parseFechaNacimiento(hoy, NOW)).toMatchObject({ ok: true, value: { edad: 18 } });
    const r = parseFechaNacimiento(manana, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("mayor de 18");
    expect(parseFechaNacimiento("2/12/2008", NOW).ok).toBe(false); // cumple 18 mañana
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

describe("parseTexto", () => {
  it("límite y vacío", () => {
    expect(parseTexto("x".repeat(601), 600, "diagnóstico").ok).toBe(false);
    expect(parseTexto("x".repeat(600), 600, "diagnóstico").ok).toBe(true);
    const r = parseTexto("  ", 80, "localidad");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("localidad");
  });
});
