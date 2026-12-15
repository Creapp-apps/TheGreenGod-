import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { decideConsent, extractConsent } from "./consent-extract";

const e = { nombre: "Oscar Sebastian", apellido: "Veron", dni: "43861563" };
const ok = { esConsentimiento: true, pacienteDni: "43.861.563", diagnostico: " insomnio, ansiedad ", sintomas: "dolor", producto: "Aceite CBD:THC 20:1" };

describe("consentimiento bilateral: extracción", () => {
  it("extrae y limpia los campos clínicos y lo observado", () => {
    const r = decideConsent({ ...ok, medico: "Dra. Paz", matricula: "MP 123" });
    expect(r).toEqual({ ok: true, datos: { diagnostico: "insomnio, ansiedad", sintomas: "dolor", producto: "Aceite CBD:THC 20:1" }, observado: { dni: "43861563", medico: "Dra. Paz", matricula: "MP 123" } });
  });
  it("rechaza lo que no es consentimiento", () => {
    expect(decideConsent({ esConsentimiento: false })).toEqual({ ok: false, error: "no_es_consentimiento" });
  });
  it("otro DNI no rechaza: queda observado para el cruce", () => {
    const r = decideConsent({ ...ok, pacienteDni: "11222333" });
    expect(r.ok && r.observado.dni).toBe("11222333");
  });
  it("sin datos clínicos: no legible", () => {
    expect(decideConsent({ esConsentimiento: true, pacienteDni: "43861563" })).toEqual({ ok: false, error: "no_legible" });
  });
  it("falla del modelo: no acepta", async () => {
    expect(await extractConsent(new Uint8Array(1), "application/pdf", e, { extract: async () => { throw new Error("x"); } })).toEqual({ ok: false, error: "fallo" });
  });
});
