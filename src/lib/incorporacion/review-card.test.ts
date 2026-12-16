import { describe, expect, test } from "vitest";
import { ensureReviewCard } from "./review-card";

type Card = { id: string; step: string; lead_id: string };

function fakeDb(opts: { member?: boolean; leads?: string[]; cards?: Card[] }) {
  const cards = [...(opts.cards ?? [])];
  const inserts: { table: string; row: Record<string, unknown> }[] = [];
  const updates: Record<string, unknown>[] = [];
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    const result = () =>
      table === "members" ? { data: opts.member ? { id: "m" } : null }
      : table === "leads" ? { data: (opts.leads ?? []).map((id) => ({ id })) }
      : { data: cards };
    q.select = () => q;
    q.eq = () => q;
    q.in = () => q;
    q.order = () => q;
    q.maybeSingle = async () => result();
    q.single = async () => ({ data: { id: "lead-nuevo" }, error: null });
    q.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
    q.insert = (row: Record<string, unknown>) => {
      inserts.push({ table, row });
      return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "lead-nuevo" }, error: null }) }) });
    };
    q.update = (patch: Record<string, unknown>) => ({ eq: async () => (updates.push(patch), { error: null }) });
    return q;
  };
  return { db: { from: chain } as never, inserts, updates };
}

describe("ensureReviewCard: el médico confirmó el turno", () => {
  test("persona nueva (sin lead ni tarjeta): crea lead y tarjeta en revisión médica", async () => {
    const { db, inserts } = fakeDb({});
    expect(await ensureReviewCard(db, "c1")).toBe("creada");
    expect(inserts.map((i) => i.table)).toEqual(["leads", "member_onboarding"]);
    expect(inserts[1].row).toMatchObject({ lead_id: "lead-nuevo", step: "en_revision_medica" });
  });
  test("con lead pero sin tarjeta: crea la tarjeta sobre su lead", async () => {
    const { db, inserts } = fakeDb({ leads: ["l1"] });
    expect(await ensureReviewCard(db, "c1")).toBe("creada");
    expect(inserts).toHaveLength(1);
    expect(inserts[0].row).toMatchObject({ lead_id: "l1", step: "en_revision_medica" });
  });
  test("tarjeta en «En proceso» (firmó antes): pasa a revisión médica, sin duplicar", async () => {
    const { db, inserts, updates } = fakeDb({ leads: ["l1"], cards: [{ id: "k1", step: "en_proceso", lead_id: "l1" }] });
    expect(await ensureReviewCard(db, "c1")).toBe("movida");
    expect(inserts).toHaveLength(0);
    expect(updates[0]).toMatchObject({ step: "en_revision_medica" });
  });
  test("ya en revisión médica: no cambia nada", async () => {
    const { db, inserts, updates } = fakeDb({ leads: ["l1"], cards: [{ id: "k1", step: "en_revision_medica", lead_id: "l1" }] });
    expect(await ensureReviewCard(db, "c1")).toBe("ya_en_revision");
    expect(inserts.length + updates.length).toBe(0);
  });
  test("ya es socia: no se toca nada", async () => {
    const { db, inserts, updates } = fakeDb({ member: true, leads: ["l1"] });
    expect(await ensureReviewCard(db, "c1")).toBe("ya_es_socio");
    expect(inserts.length + updates.length).toBe(0);
  });
  test("tarjeta de baja anterior: se abre una nueva (no reabre la cerrada)", async () => {
    const { db, inserts } = fakeDb({ leads: ["l1"], cards: [{ id: "k1", step: "descartada", lead_id: "l1" }] });
    expect(await ensureReviewCard(db, "c1")).toBe("creada");
    expect(inserts[0].row).toMatchObject({ step: "en_revision_medica" });
  });
});
