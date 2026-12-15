import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { decideConsent, extractConsent } from "./consent-extract";

const e = { nombre: "Oscar Sebastian", apellido: "Veron", dni: "43861563" };
const ok = { esConsentimiento: true, pacienteDni: "43.861.563", diagnostico: " insomnio, ansiedad ", sintomas: "dolor", producto: "Aceite CBD:THC 20:1" };

describe("consentimiento bilateral: extracción", () => {
  it("extrae y limpia los campos clínicos", () => {
    const r = decideConsent(ok, e);
    expect(r).toEqual({ ok: true, avisos: [], datos: { diagnostico: "insomnio, ansiedad", sintomas: "dolor", producto: "Aceite CBD:THC 20:1" } });
  });
  it("rechaza lo que no es consentimiento", () => {
    expect(decideConsent({ esConsentimiento: false }, e)).toEqual({ ok: false, error: "no_es_consentimiento" });
  });
  it("rechaza un consentimiento de otro DNI", () => {
    expect(decideConsent({ ...ok, pacienteDni: "11222333" }, e)).toEqual({ ok: false, error: "dni_distinto" });
  });
  it("nombre distinto sin DNI legible: aviso", () => {
    const r = decideConsent({ ...ok, pacienteDni: undefined, pacienteNombre: "Juan Perez" }, e);
    expect(r.ok && r.avisos.length).toBe(1);
  });
  it("sin datos clínicos: no legible", () => {
    expect(decideConsent({ esConsentimiento: true, pacienteDni: "43861563" }, e)).toEqual({ ok: false, error: "no_legible" });
  });
  it("falla del modelo: no acepta", async () => {
    expect(await extractConsent(new Uint8Array(1), "application/pdf", e, { extract: async () => { throw new Error("x"); } })).toEqual({ ok: false, error: "fallo" });
  });
});
