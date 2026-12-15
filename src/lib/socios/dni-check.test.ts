import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { cuilValido, decideDni, mrzCheck, parseMrz, checkDniFiles } from "./dni-check";

const T = "2026-12-15";
const dorso = { esDni: true, lado: "dorso", calidad: "buena", cuil: "20-43861563-7", domicilio: "PARENTE 460 - MONTE GRANDE - ESTEBAN ECHEVERRÍA - BUENOS AIRES", calle: "Parente", altura: "460", localidad: "Monte Grande", partido: "Esteban Echeverría", provincia: "Buenos Aires",
  mrz1: "IDARG43861563<6<<<<<<<<<<<<<<<", mrz2: "0110233M3106291ARG<<<<<<<<<<<6", mrz3: "VERON<<OSCAR<SEBASTIAN<<<<<<<<<" };
const frente = { esDni: true, lado: "frente", calidad: "buena", apellido: "VERON", nombres: "OSCAR SEBASTIAN", numeroDocumento: "43.861.563", sexo: "M", nacionalidad: "ARGENTINA", fechaNacimiento: "2001-10-23", fechaEmision: "2016-06-29", fechaVencimiento: "2031-06-29" };

describe("MRZ y CUIL", () => {
  it("dígitos de control", () => {
    expect(mrzCheck("43861563<")).toBe(6);
    expect(mrzCheck("011023")).toBe(3);
    expect(mrzCheck("310629")).toBe(1);
    expect(cuilValido("20-43861563-7")).toBe(true);
    expect(cuilValido("20-43861568-7")).toBe(false);
  });
  it("parsea las tres líneas del DNI de Oscar", () => {
    expect(parseMrz(dorso.mrz1, dorso.mrz2, dorso.mrz3, T)).toEqual({ doc: "43861563", docOk: true, nacimiento: "2001-10-23", nacimientoOk: true, sexo: "M", vencimiento: "2031-06-29", vencimientoOk: true, apellido: "VERON", nombres: "OSCAR SEBASTIAN" });
  });
});

describe("DNI: lectura sensible", () => {
  it("frente + dorso consistentes: sin alertas y con datos", () => {
    const r = decideDni([frente, dorso], T);
    expect(r).toMatchObject({ ok: true, alertas: [], datos: { dni: "43861563", nacimiento: "2001-10-23", sexo: "M", nacionalidad: "Argentina" } });
    expect(r.ok && r.observado).toMatchObject({ nombre: "OSCAR SEBASTIAN VERON", calle: "Parente", altura: "460", localidad: "Esteban Echeverría / Monte Grande" });
  });
  it("rechaza lo que no es un DNI", () => {
    expect(decideDni([{ esDni: false }], T)).toEqual({ ok: false, error: "no_es_dni" });
  });
  it("foto de mala calidad: alerta inmediata", () => {
    const r = decideDni([{ ...frente, calidad: "mala" }], T);
    expect(r.ok && r.alertas[0]).toMatchObject({ severity: "alerta" });
  });
  it("campos dudosos que marca la IA", () => {
    const r = decideDni([{ ...frente, camposDudosos: ["numeroDocumento"] }], T);
    expect(r.ok && r.alertas.some((a) => a.message.includes("número de documento"))).toBe(true);
  });
  it("número que no coincide entre frente y zona de lectura", () => {
    const r = decideDni([{ ...frente, numeroDocumento: "43861568" }, dorso], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|numero" && a.severity === "alerta")).toBe(true);
  });
  it("MRZ mal leído: no pasa el control", () => {
    const r = decideDni([frente, { ...dorso, mrz2: "0110238M3106291ARG<<<<<<<<<<<6" }], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|mrz-nac")).toBe(true);
  });
  it("fecha de nacimiento impresa distinta de la MRZ", () => {
    const r = decideDni([{ ...frente, fechaNacimiento: "2001-10-28" }, dorso], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|nac")).toBe(true);
  });
  it("las dos fotos dicen cosas distintas", () => {
    const r = decideDni([frente, { ...frente, lado: "frente", numeroDocumento: "43861560" }], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|dos-fotos-numeroDocumento")).toBe(true);
  });
  it("vencido: duda", () => {
    const r = decideDni([{ ...frente, fechaVencimiento: "2020-01-01" }], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|vencido")).toBe(true);
  });
  it("vencimiento impreso mal leído: manda la zona de lectura si pasa su control", () => {
    // dorso: vencimiento 2031-06-29 con control válido; la foto lo leyó como 2026-06-29 (y «vencido» sería falso)
    const r = decideDni([frente, { ...dorso, fechaVencimiento: "2026-01-29" }], "2026-12-15");
    expect(r.ok && r.alertas.some((a) => a.id === "dni|ven" || a.id === "dni|vencido")).toBe(false);
  });
  it("vencimiento realmente vencido según la zona de lectura sigue avisando", () => {
    const r = decideDni([frente, dorso], "2035-01-01");
    expect(r.ok && r.alertas.some((a) => a.id === "dni|vencido")).toBe(true);
  });
  it("sin nada legible", () => {
    expect(decideDni([{ esDni: true, calidad: "mala" }], T)).toEqual({ ok: false, error: "no_legible" });
  });
  it("falla del modelo: no acepta", async () => {
    expect(await checkDniFiles([{ bytes: new Uint8Array(1), mime: "image/jpeg" }], { extract: async () => { throw new Error("x"); } })).toEqual({ ok: false, error: "fallo" });
  });
  it("lo confirmado por la zona de lectura no alarma aunque la foto sea regular o la IA dude de campos sin uso", () => {
    const r = decideDni([{ ...frente, calidad: "regular", camposDudosos: ["fechaEmision", "nacionalidad", "numeroDocumento", "apellido"] }, dorso], T);
    expect(r).toMatchObject({ ok: true, alertas: [] });
  });
  it("campos sin uso nunca alarman", () => {
    const r = decideDni([{ ...frente, camposDudosos: ["fechaEmision", "nacionalidad"] }], T);
    expect(r.ok && r.alertas).toEqual([]);
  });
  it("ubica el retrato para recortarlo", () => {
    const r = decideDni([{ ...frente, fotoCaja: [200, 100, 600, 400], fotoRotacion: 90 }], T);
    expect(r.ok && r.foto).toEqual({ archivo: 0, caja: [200, 100, 600, 400], rotacion: 90 });
    const bad = decideDni([{ ...frente, fotoCaja: [0, 0, 10, 10] }], T);
    expect(bad.ok && bad.foto).toBeUndefined();
  });
  it("DNI digital (captura de Mi Argentina): sin zona de lectura ni CUIL, con encabezado", () => {
    const frenteDigital = { esDni: true, formato: "digital", lado: "frente", calidad: "buena", nombreEncabezado: "Thomás Nahuel Quiroga", apellido: "QUIROGA", nombres: "Thomás Nahuel", numeroDocumento: "46.982.196", sexo: "M", nacionalidad: "ARGENTINA", fechaNacimiento: "31 DIC / DEC 2005", fechaEmision: "10 ENE / JAN 2024", fechaVencimiento: "10 ENE / JAN 2039" };
    const dorsoDigital = { esDni: true, formato: "digital", lado: "dorso", calidad: "buena", nombreEncabezado: "Thomás Nahuel Quiroga", domicilio: "MENDOZA 257 ARGENTINO, CHAMICAL, 5380", calle: "Mendoza", altura: "257", localidad: "Argentino", partido: "Chamical" };
    const r = decideDni([frenteDigital, dorsoDigital], T);
    expect(r).toMatchObject({ ok: true, alertas: [], datos: { dni: "46982196", nacimiento: "2005-12-31", sexo: "M" } });
    expect(r.ok && r.observado).toMatchObject({ nombre: "Thomás Nahuel QUIROGA", calle: "Mendoza", altura: "257" });
  });
  it("DNI digital: si el encabezado no coincide con la tarjeta, alerta", () => {
    const r = decideDni([{ esDni: true, formato: "digital", calidad: "buena", nombreEncabezado: "Juan Perez", apellido: "QUIROGA", nombres: "Thomás Nahuel", numeroDocumento: "46982196" }], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|encabezado")).toBe(true);
  });
  it("el dorso no trae apellido, nombre ni número: que el modelo los marque dudosos ahí no alarma", () => {
    const frente = { esDni: true, formato: "digital", lado: "frente", calidad: "buena", apellido: "QUIROGA", nombres: "Thomás Nahuel", numeroDocumento: "46.982.196", sexo: "M", fechaNacimiento: "31 DIC / DEC 2005" };
    const dorso = { esDni: true, formato: "digital", lado: "dorso", calidad: "buena", domicilio: "MENDOZA 257 ARGENTINO, CHAMICAL, 5380", camposDudosos: ["apellido", "nombres", "numeroDocumento", "sexo", "fechaNacimiento"] };
    const r = decideDni([frente, dorso], T);
    expect(r.ok && r.alertas).toEqual([]);
  });
  it("una duda en un archivo que sí trae el campo se sigue avisando", () => {
    const r = decideDni([{ esDni: true, calidad: "buena", apellido: "QUIROGA", nombres: "Ana", numeroDocumento: "46982196", camposDudosos: ["numeroDocumento"] }], T);
    expect(r.ok && r.alertas.some((a) => a.id === "dni|duda-numerodocumento")).toBe(true);
  });
});
