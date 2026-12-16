import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { inspectUpload } from "./doc-gate";

const bytes = new Uint8Array([1]);
const ORG = "Plutarco 5588, Moreno, La Perlita";
const cred = (calle: string, altura: string) => async () => ({ esCredencial: true, pacienteNombre: "Juan Maza", pacienteDni: "40135782", calle, altura, localidad: "Moreno", provincia: "Buenos Aires", tramite: "123", emision: "2026-12-01", vencimiento: "2027-12-01", modalidad: "autocultivo" });

describe("inspectUpload", () => {
  test("rechaza un archivo que no es un consentimiento (p. ej. una orden de compra)", async () => {
    const r = await inspectUpload("consentimiento", bytes, "application/pdf", ORG, { extract: async () => ({ esConsentimiento: false }) });
    expect(r.wrong).toBe(true);
  });
  test("rechaza un archivo que no es un DNI", async () => {
    const r = await inspectUpload("dni_frente", bytes, "image/jpeg", ORG, { extract: async () => ({ esDni: false }) });
    expect(r.wrong).toBe(true);
  });
  test("rechaza una credencial que no es una credencial (frente y dorso)", async () => {
    for (const k of ["credencial_frente", "credencial_dorso"] as const) {
      expect((await inspectUpload(k, bytes, "application/pdf", ORG, { extract: async () => ({ esCredencial: false }) })).wrong).toBe(true);
    }
  });
  test("si la IA falla, no bloquea", async () => {
    const r = await inspectUpload("consentimiento", bytes, "application/pdf", ORG, { extract: async () => { throw new Error("boom"); } });
    expect(r).toEqual({ wrong: false, cultivo: null });
  });
  test("credencial con otro lugar de cultivo: avisa pero no rechaza", async () => {
    const r = await inspectUpload("credencial_frente", bytes, "application/pdf", ORG, { extract: cred("Av. Rivadavia", "1234") });
    expect(r.wrong).toBe(false);
    expect(r.cultivo?.leido).toContain("Rivadavia");
  });
  test("credencial con el cultivo de la ONG: sin aviso", async () => {
    const r = await inspectUpload("credencial_frente", bytes, "application/pdf", ORG, { extract: cred("Plutarco", "5588") });
    expect(r).toEqual({ wrong: false, cultivo: null });
  });
  test("el dorso de la credencial nunca avisa del cultivo", async () => {
    const r = await inspectUpload("credencial_dorso", bytes, "application/pdf", ORG, { extract: cred("Otra", "1") });
    expect(r.cultivo).toBeNull();
  });
});
