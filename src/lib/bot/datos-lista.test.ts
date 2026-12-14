import { describe, expect, it } from "vitest";
import { asocStepsFor } from "./flow";
import { aTextoConRotulos, parseLista, plantilla, tieneRotulos } from "./datos-lista";

const steps = asocStepsFor("whatsapp");
const ig = asocStepsFor("instagram");
const read = (t: string, pend = steps) => parseLista(t, steps, pend);

const COMPLETO = `Nombre y apellido: Gabriela Alejandra Galarza Puig
Fecha de nacimiento (DD/MM/AAAA): 30/04/1974
DNI (solo números): 23.902.712
Email: gabitagaluig@gmail.com
Código de vinculación REPROCANN (13 caracteres): 2kWKqXo618302
N° de trámite (6 dígitos): 123456
Domicilio: Av. Siempre Viva 742
Localidad: Rosario
Provincia: Santa Fe
Diagnóstico o motivo de consulta: dolor crónico`;

describe("plantilla", () => {
  it("una línea «Rótulo: » por dato del canal (en WhatsApp sin teléfono)", () => {
    expect(plantilla(steps).split("\n")).toHaveLength(11);
    expect(plantilla(steps)).not.toContain("Teléfono");
    expect(plantilla(ig)).toContain("Teléfono (con código de área, solo números): ");
  });
});

describe("parseLista", () => {
  it("lee la lista completa copiada y completada: todo válido", () => {
    const r = read(COMPLETO);
    expect(r.reconocidos).toBe(9);
    expect(r.errores).toEqual({});
    expect(r.ok.a_dni).toEqual({ dni: "23902712" });
    expect(r.ok.a_nombre).toEqual({ nombre: expect.any(String), apellido: expect.any(String) });
    expect(r.ok.a_nacimiento?.fecha_nacimiento).toBe("1974-04-30");
  });
  it("separa lo válido de lo inválido con el mensaje del validador", () => {
    const r = read("DNI: 123\nEmail: ana@mail.com\nCódigo: corto");
    expect(r.ok.a_email).toEqual({ email: "ana@mail.com" });
    expect(Object.keys(r.errores).sort()).toEqual(["a_codigo", "a_dni"]);
    expect(r.errores.a_dni!.length).toBeGreaterThan(5);
  });
  it("tolera viñetas, numeración, negritas, sinónimos, mayúsculas y «=»", () => {
    const r = read("1) *DNI*: 23902712\n- mail = ana@mail.com\n• Dirección: Calle 1 123\nCIUDAD: Rosario");
    expect(Object.keys(r.ok).sort()).toEqual(["a_dni", "a_domicilio", "a_email", "a_localidad"]);
  });
  it("una línea en blanco («DNI:») no cuenta: la plantilla sin tocar no se lee como datos", () => {
    expect(read(plantilla(steps)).reconocidos).toBe(0);
  });
  it("el diagnóstico puede ocupar varias líneas", () => {
    const r = read("Diagnóstico: dolor crónico\nde espalda y cervical\nDNI: 23902712");
    expect(r.ok.a_diagnostico).toEqual({ diagnostico: "dolor crónico de espalda y cervical" });
    expect(r.ok.a_dni).toBeDefined();
  });
  it("un rótulo ajeno no se pega al dato anterior", () => {
    const r = read("Diagnóstico: insomnio\nObra social: OSDE\nDNI: 23902712");
    expect(r.ok.a_diagnostico).toEqual({ diagnostico: "insomnio" });
  });
  it("no toma pasos que no son del canal (teléfono en WhatsApp)", () => {
    expect(read("Teléfono: 1167497341").reconocidos).toBe(0);
    expect(parseLista("Teléfono: 1167497341", ig, ig).ok.a_telefono).toEqual({ telefono: "1167497341" });
  });
  it("sin rótulos: con un solo pendiente el texto es ese dato", () => {
    const codigo = steps.filter((s) => s.state === "a_codigo");
    expect(read("2kWKqXo618302", codigo).ok.a_codigo).toEqual({ codigo_vinculacion: "2kWKqXo618302" });
  });
  it("sin rótulos y sin la última línea (el diagnóstico en blanco): las demás se leen en orden", () => {
    const diez = ["Nicolás Albarracín", "16/03/1997", "40241910", "nico@mail.com", "ABC123DEF4567", "Felipe Lavallol 105", "Isidro Casanova", "Buenos Aires", "Dra. Gómez", "MN 1234"];
    const r = read(diez.join("\n"));
    expect(r.ok.a_dni).toEqual({ dni: "40241910" });
    expect(r.ok.a_domicilio).toEqual({ domicilio: "Felipe Lavallol 105" });
    expect(r.ok.a_provincia).toEqual({ provincia: "Buenos Aires" });
    expect(r.ok.a_medico).toEqual({ medico_tratante: "Dra. Gómez" });
    expect(r.reconocidos).toBe(10);
  });

  it("con menos líneas que eso no se adivina nada", () => {
    expect(read(["Ana Pérez", "30123456", "ana@mail.com"].join("\n")).reconocidos).toBe(0);
  });

  it("sin rótulos: tantas líneas como pendientes se leen en orden", () => {
    const dos = steps.filter((s) => ["a_dni", "a_email"].includes(s.state));
    expect(read("23902712\nana@mail.com", dos).ok).toEqual({ a_dni: { dni: "23902712" }, a_email: { email: "ana@mail.com" } });
  });
  it("sin rótulos y sin coincidencia de cantidad: no entiende nada", () => {
    expect(read("hola, ¿cuánto sale?").reconocidos).toBe(0);
  });
});

describe("médico y matrícula", () => {
  it("la plantilla los pide, entre la provincia y el diagnóstico", () => {
    const rot = plantilla(steps).split("\n").map((l) => l.split(":")[0]);
    expect(rot.slice(rot.indexOf("Provincia"))).toEqual(["Provincia", "Profesional tratante", "Matrícula del profesional", "Diagnóstico o motivo de consulta"]);
  });
  it("se leen de la lista que completa la persona", () => {
    const r = read("Médico/a tratante: Dra. Gómez\nMatrícula: MN 1234\nDNI: 23902712");
    expect(r.ok).toMatchObject({ a_medico: { medico_tratante: "Dra. Gómez" }, a_matricula: { medico_matricula: "MN 1234" }, a_dni: { dni: "23902712" } });
  });
  it("también con los rótulos cortos («Médico», «Profesional»)", () => {
    expect(read("Médico: Dr. Pérez").ok.a_medico).toEqual({ medico_tratante: "Dr. Pérez" });
    expect(read("Profesional tratante: Dra. Ruiz").ok.a_medico).toEqual({ medico_tratante: "Dra. Ruiz" });
  });
});

describe("tieneRotulos / aTextoConRotulos", () => {
  it("detecta rótulos y arma texto que vuelve a leerse igual", () => {
    expect(tieneRotulos("Me llamo Ana y mi DNI es 23902712", steps)).toBe(false);
    expect(tieneRotulos("DNI: 23902712", steps)).toBe(true);
    const t = aTextoConRotulos({ a_dni: "23.902.712", a_email: "ana@mail.com", a_provincia: "  " });
    expect(read(t).ok).toEqual({ a_dni: { dni: "23902712" }, a_email: { email: "ana@mail.com" } });
  });
});
