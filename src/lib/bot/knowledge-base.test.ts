import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { BASE_MAX_CHARS, buildKnowledgeBase } from "./knowledge-base";
import { TOPIC_IDS } from "./interpreter";

const ONG = { name: "ONG Uno", legalName: null, email: null, phone: null, address: null };

describe("buildKnowledgeBase", () => {
  const base = buildKnowledgeBase({}, ONG);
  it("tiene un bloque por tema y el alta, dentro del tope", () => {
    for (const id of TOPIC_IDS) expect(base).toContain(`[tema:${id}]`);
    expect(base).toContain("[alta]");
    expect(base.length).toBeLessThanOrEqual(BASE_MAX_CHARS);
  });
  it("sin enlaces ni placeholders sin completar", () => {
    expect(base).not.toMatch(/https?:|\{\{/);
  });
  it("lo cargado por la ONG pisa el texto genérico", () => {
    const b = buildKnowledgeBase({ costo: ["Cuota de prueba única."] }, ONG);
    expect(b).toContain("Cuota de prueba única.");
  });
  it("omite bloques enteros si no entran", () => {
    const long = "x".repeat(2500);
    const b = buildKnowledgeBase({ costo: [long], medico: [long], confianza: [long] }, ONG);
    expect(b.length).toBeLessThanOrEqual(BASE_MAX_CHARS);
    // los bloques que no entran se omiten completos, no se cortan: o está el texto entero o no está
    expect((b.match(/x{2500}/g) ?? []).length).toBeLessThan(3);
    expect(b).not.toMatch(/x{2501}/);
    expect(b).not.toMatch(/x+$/);
  });
  it("agrega un bloque [propia:…] por respuesta propia, después de los temas", () => {
    const b = buildKnowledgeBase({ extras: [{ titulo: "Envíos", respuesta: "Sí, enviamos a todo el país." }] }, ONG);
    expect(b).toContain("[propia:Envíos]\nSí, enviamos a todo el país.");
    expect(b.indexOf("[propia:Envíos]")).toBeGreaterThan(b.indexOf("[tema:datos]"));
  });
  it("neutraliza las comillas triples", () => {
    const b = buildKnowledgeBase({ extras: [{ titulo: 'A"""B', respuesta: 'x """ y' }] }, ONG);
    expect(b).not.toContain('"""');
  });
  it("entran 10 respuestas propias de ~400 caracteres dentro del tope", () => {
    const extras = Array.from({ length: 10 }, (_, i) => ({ titulo: `Tema ${i}`, respuesta: "r".repeat(400) }));
    const b = buildKnowledgeBase({ extras }, ONG);
    expect(BASE_MAX_CHARS).toBe(8500);
    expect(b.length).toBeLessThanOrEqual(BASE_MAX_CHARS);
    expect(b).toContain("[propia:Tema 9]");
  });
  it("las propias que no entran se omiten enteras", () => {
    const extras = Array.from({ length: 10 }, (_, i) => ({ titulo: `Tema ${i}`, respuesta: "r".repeat(900) }));
    const b = buildKnowledgeBase({ extras, costo: ["x".repeat(500)] }, ONG);
    expect(b.length).toBeLessThanOrEqual(BASE_MAX_CHARS);
    expect(b).not.toContain("[propia:Tema 9]");
  });
});
