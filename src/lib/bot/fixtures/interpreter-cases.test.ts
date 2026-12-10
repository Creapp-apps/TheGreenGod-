import { describe, expect, it } from "vitest";
import { isBotStateId } from "../flow.types";
import cases from "./interpreter-cases.json";

const KINDS = ["opcion", "tema", "humano", "fuera_de_tema", "info"];
const TOPICS = ["asociarme", "reprocann", "costo", "tiempo", "turno", "medico", "confianza", "datos"];

type Case = {
  id: string;
  state: string;
  text: string;
  history?: { from: string; text: string }[];
  options?: { id: string; label: string }[];
  topics?: boolean;
  dataStep?: boolean;
  conversational?: boolean;
  nota?: string;
  expect: { kind: string; optionId?: string; topic?: string };
};
const all = cases as Case[];

describe("fixtures del intérprete", () => {
  it("tiene al menos 20 casos con ids únicos", () => {
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
  });
  it.each(all.map((c) => [c.id, c] as const))("%s tiene forma válida", (_id, c) => {
    expect(isBotStateId(c.state)).toBe(true);
    expect(c.text.length).toBeGreaterThan(0);
    expect(KINDS).toContain(c.expect.kind);
    if (c.expect.optionId) expect((c.options ?? []).map((o) => o.id)).toContain(c.expect.optionId);
    if (c.expect.kind === "opcion") expect(c.expect.optionId).toBeTruthy();
    if (c.expect.topic) expect(TOPICS).toContain(c.expect.topic);
    if (c.expect.kind === "tema") expect(c.expect.topic).toBeTruthy();
    if (c.conversational) expect(c.dataStep).toBeFalsy(); // el modo conversacional nunca corre en pasos de datos
    for (const h of c.history ?? []) {
      expect(["persona", "bot"]).toContain(h.from);
      expect(h.text.length).toBeGreaterThan(0);
    }
  });
});
