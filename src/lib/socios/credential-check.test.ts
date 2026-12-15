import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { decideCredential, mergeResults, toIso, checkCredentialFile } from "./credential-check";

const exp = { nombre: "Oscar Sebastian", apellido: "Veron", dni: "43861563" };
const dorso = { esCredencial: true, tramite: "506900", emision: "12/12/2026", vencimiento: "2029-12-12", modalidad: "Paciente con autocultivo", plantas: "9" };

describe("credencial REPROCANN", () => {
  it("toIso", () => {
    expect(toIso("12/12/2026")).toBe("2026-12-12");
    expect(toIso("31/02/2026")).toBeUndefined();
    expect(toIso("basura")).toBeUndefined();
  });
  it("dorso: extrae los 5 datos", () => {
    const r = decideCredential(dorso, exp, "2026-12-15");
    expect(r).toEqual({ ok: true, avisos: [], datos: { tramite: "506900", emision: "2026-12-12", vencimiento: "2029-12-12", modalidad: "autocultivo", plantas_cantidad: "9" } });
  });
  it("rechaza lo que no es credencial", () => {
    expect(decideCredential({ esCredencial: false }, exp)).toEqual({ ok: false, error: "no_es_credencial" });
  });
  it("rechaza credencial de otro DNI", () => {
    expect(decideCredential({ ...dorso, pacienteDni: "11222333" }, exp)).toEqual({ ok: false, error: "dni_distinto" });
  });
  it("nombre distinto sin DNI legible: aviso, no rechazo", () => {
    const r = decideCredential({ ...dorso, pacienteNombre: "Juan Perez" }, exp, "2026-12-15");
    expect(r.ok && r.avisos.length).toBe(1);
  });
  it("vencida: aviso", () => {
    const r = decideCredential({ ...dorso, vencimiento: "2020-01-01", emision: "2017-01-01" }, exp, "2026-12-15");
    expect(r.ok && r.avisos).toContain("La credencial figura vencida.");
  });
  it("une frente y dorso", () => {
    const frente = decideCredential({ esCredencial: true, pacienteDni: "43.861.563", pacienteNombre: "Oscar Sebastian VERON" }, exp);
    const m = mergeResults([frente, decideCredential(dorso, exp, "2026-12-15")]);
    expect(m.ok && m.datos.tramite).toBe("506900");
  });
  it("solo frente sin datos: no legible", () => {
    expect(mergeResults([decideCredential({ esCredencial: true, pacienteDni: "43861563" }, exp)])).toEqual({ ok: false, error: "no_legible" });
  });
  it("un archivo malo rechaza el conjunto", () => {
    expect(mergeResults([decideCredential(dorso, exp), decideCredential({ esCredencial: false }, exp)]).ok).toBe(false);
  });
  it("falla del modelo: no acepta", async () => {
    const r = await checkCredentialFile(new Uint8Array(1), "image/png", exp, { extract: async () => { throw new Error("x"); } });
    expect(r).toEqual({ ok: false, error: "fallo" });
  });
});
