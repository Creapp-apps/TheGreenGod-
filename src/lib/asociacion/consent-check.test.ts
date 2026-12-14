import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { checkConsent, decideFromExtract, decideFromText, namesMatch, textHasDni } from "./consent-check";

const e = { nombre: "Juan Sebastián", apellido: "Maza", dni: "30.111.222" };
const pad = " ".repeat(10) + "x".repeat(130);

describe("textHasDni", () => {
  it("acepta puntos, espacios o dígitos corridos", () => {
    for (const t of ["DNI 30.111.222", "DNI 30 111 222", "DNI: 30111222."]) expect(textHasDni(t, e.dni)).toBe(true);
  });
  it("no toma un número más largo que lo contiene", () => {
    expect(textHasDni("Trámite 2301112229", e.dni)).toBe(false);
    expect(textHasDni("DNI 30.111.223", e.dni)).toBe(false);
  });
});

describe("namesMatch", () => {
  it("ignora tildes, mayúsculas y orden; alcanza con dos palabras", () => {
    expect(namesMatch("MAZA, JUAN SEBASTIAN", e.nombre, e.apellido)).toBe(true);
    expect(namesMatch("Juan Maza", e.nombre, e.apellido)).toBe(true);
  });
  it("una sola palabra no alcanza", () => {
    expect(namesMatch("Pedro Maza", e.nombre, e.apellido)).toBe(false);
  });
});

describe("decideFromText", () => {
  it("coincide con nombre y DNI", () => {
    expect(decideFromText(`Paciente: Maza Juan Sebastian DNI 30.111.222 ${pad}`, e)).toMatchObject({ status: "coincide", via: "texto" });
  });
  it("DNI sin nombre o nombre sin DNI no es un coincide", () => {
    expect(decideFromText(`Paciente: Pedro Gómez DNI 30111222 ${pad}`, e)).toMatchObject({ status: "no_coincide", motivo: "nombre_distinto" });
    expect(decideFromText(`Paciente: Juan Sebastian Maza ${pad}`, e)).toMatchObject({ status: "sin_verificar", motivo: "dni_no_encontrado" });
  });
  it("ni nombre ni DNI: no coincide", () => {
    expect(decideFromText(`Paciente: Pedro Gómez DNI 20111222 ${pad}`, e)).toMatchObject({ status: "no_coincide", motivo: "nombre_y_dni_distintos" });
  });
});

describe("decideFromExtract", () => {
  it("coincide, o no coincide si lo leído es otro", () => {
    expect(decideFromExtract({ esConsentimiento: true, pacienteNombre: "Juan Sebastian Maza", pacienteDni: "30111222" }, e).status).toBe("coincide");
    expect(decideFromExtract({ esConsentimiento: true, pacienteNombre: "Juan Sebastian Maza", pacienteDni: "27111222" }, e)).toMatchObject({ status: "no_coincide", motivo: "dni_distinto" });
    expect(decideFromExtract({ esConsentimiento: false }, e)).toMatchObject({ status: "no_coincide", motivo: "no_parece_consentimiento" });
  });
  it("sin datos legibles queda sin verificar", () => {
    expect(decideFromExtract({ esConsentimiento: true }, e).status).toBe("sin_verificar");
  });
});

describe("checkConsent", () => {
  const b = new Uint8Array([1]);
  it("PDF con texto: no llama a la IA", async () => {
    const extract = vi.fn();
    const r = await checkConsent(b, "application/pdf", e, { readText: async () => `Maza Juan Sebastian DNI 30111222 ${pad}`, extract });
    expect(r.status).toBe("coincide");
    expect(extract).not.toHaveBeenCalled();
  });
  it("PDF escaneado (sin texto) usa la IA", async () => {
    const r = await checkConsent(b, "application/pdf", e, { readText: async () => "", extract: async () => ({ esConsentimiento: true, pacienteNombre: "Juan Sebastian Maza", pacienteDni: "30.111.222" }) });
    expect(r).toMatchObject({ status: "coincide", via: "ia" });
  });
  it("si la IA falla queda sin verificar, no bloquea", async () => {
    expect((await checkConsent(b, "image/png", e, { extract: async () => { throw new Error("x"); } })).status).toBe("sin_verificar");
    expect((await checkConsent(b, "image/png", e, { extract: async () => ({ foo: 1 }) })).status).toBe("sin_verificar");
  });
});
