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
    const long = "x".repeat(1000);
    const b = buildKnowledgeBase({ costo: [long], medico: [long], confianza: [long] }, ONG);
    expect(b.length).toBeLessThanOrEqual(BASE_MAX_CHARS);
    expect(b).not.toContain("[alta]"); // los bloques que no entran se omiten completos, no se cortan
  });
});
