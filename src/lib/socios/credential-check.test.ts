import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { cultivoAlert, decideCredential, mergeResults, toIso, checkCredentialFile } from "./credential-check";

const exp = { nombre: "Oscar Sebastian", apellido: "Veron", dni: "43861563" };
const dorso = { esCredencial: true, tramite: "506900", emision: "12/12/2026", vencimiento: "2029-12-12", modalidad: "Paciente con autocultivo", plantas: "9" };

describe("credencial REPROCANN", () => {
  it("toIso", () => {
    expect(toIso("12/12/2026")).toBe("2026-12-12");
    expect(toIso("31/02/2026")).toBeUndefined();
    expect(toIso("31 DIC / DEC 2005")).toBe("2005-12-31");
    expect(toIso("29 JUN/ JUN 2016")).toBe("2016-06-29");
    expect(toIso("10 ENE / JAN 2039")).toBe("2039-01-10");
    expect(toIso("basura")).toBeUndefined();
  });
  it("dorso: extrae los 5 datos y lo observado", () => {
    const r = decideCredential(dorso);
    expect(r).toMatchObject({ ok: true, datos: { tramite: "506900", emision: "2026-12-12", vencimiento: "2029-12-12", modalidad: "autocultivo", plantas_cantidad: "9" } });
  });
  it("rechaza lo que no es credencial", () => {
    expect(decideCredential({ esCredencial: false })).toEqual({ ok: false, error: "no_es_credencial" });
  });
  it("un DNI o nombre distinto NO rechaza: queda en lo observado para el cruce", () => {
    const r = decideCredential({ ...dorso, pacienteDni: "11.222.333", pacienteNombre: "Juan Perez" });
    expect(r.ok && r.observado).toMatchObject({ dni: "11222333", nombre: "Juan Perez" });
  });
  it("une frente y dorso, con domicilio del frente", () => {
    const frente = decideCredential({ esCredencial: true, pacienteDni: "43.861.563", pacienteNombre: "Oscar Sebastian VERON", calle: "Cabildo", altura: "430", partido: "Esteban Echeverría", localidad: "EL JAGÜEL", provincia: "Buenos Aires", cp: "1805" });
    const m = mergeResults([frente, decideCredential(dorso)]);
    expect(m.ok && m.datos.tramite).toBe("506900");
    expect(m.ok && m.observado).toMatchObject({ dni: "43861563", calle: "Cabildo", altura: "430", localidad: "Esteban Echeverría / EL JAGÜEL", cp: "1805", tramite: "506900" });
  });
  it("solo frente sin datos: no legible", () => {
    expect(mergeResults([decideCredential({ esCredencial: true, pacienteDni: "43861563" })])).toEqual({ ok: false, error: "no_legible" });
  });
  it("un archivo malo rechaza el conjunto", () => {
    expect(mergeResults([decideCredential(dorso), decideCredential({ esCredencial: false })]).ok).toBe(false);
  });
  it("falla del modelo: no acepta", async () => {
    const r = await checkCredentialFile(new Uint8Array(1), "image/png", exp, { extract: async () => { throw new Error("x"); } });
    expect(r).toEqual({ ok: false, error: "fallo" });
  });
});

describe("cultivoAlert", () => {
  const org = "Av. San Martín 1234, Chamical";
  it("coincide con la dirección de la ONG: sin alerta", () => {
    expect(cultivoAlert({ calle: "San Martin", altura: "1234", localidad: "Chamical" }, org)).toBeNull();
  });
  it("otra calle o altura: alerta roja", () => {
    expect(cultivoAlert({ calle: "Mendoza", altura: "257" }, org)?.severity).toBe("alerta");
    expect(cultivoAlert({ calle: "San Martin", altura: "99" }, org)?.severity).toBe("alerta");
  });
  it("sin dirección de la ONG o sin domicilio leído: no opina", () => {
    expect(cultivoAlert({ calle: "Mendoza" }, null)).toBeNull();
    expect(cultivoAlert({}, org)).toBeNull();
  });
});
