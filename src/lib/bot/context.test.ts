import { describe, expect, it } from "vitest";
import { CONTEXT_STATES, loadRecentContext } from "./context";

type Row = { direction: string; text: string | null };

// Falso mínimo de la cadena from().select().eq().order().limit().
function fakeDb(rows: Row[], fail = false) {
  const calls: Record<string, unknown[]> = {};
  const chain = {
    select: (...a: unknown[]) => ((calls.select = a), chain),
    eq: (...a: unknown[]) => ((calls.eq = a), chain),
    gte: (...a: unknown[]) => ((calls.gte = a), chain),
    order: (...a: unknown[]) => ((calls.order = a), chain),
    limit: (...a: unknown[]) => {
      calls.limit = a;
      return Promise.resolve(fail ? { data: null, error: { message: "boom" } } : { data: rows, error: null });
    },
  };
  const db = { from: (t: string) => ((calls.from = [t]), chain) };
  return { db: db as never, calls };
}

describe("loadRecentContext", () => {
  it("consulta la tabla correcta con límite 6 y orden descendente", async () => {
    const { db, calls } = fakeDb([]);
    await loadRecentContext(db, "c1");
    expect(calls.from).toEqual(["messages"]);
    expect(calls.eq).toEqual(["conversation_id", "c1"]);
    expect(calls.order).toEqual(["created_at", { ascending: false }]);
    expect(calls.limit).toEqual([6]);
  });

  it("mapea direcciones, recorta y devuelve en orden cronológico", async () => {
    const { db } = fakeDb([
      { direction: "out", text: "x".repeat(200) + "\nsegunda línea" },
      { direction: "in", text: "y".repeat(400) },
      { direction: "out", text: "Hola\n1. Algo\n2. Otro" },
    ]);
    const r = await loadRecentContext(db, "c1");
    expect(r).toEqual([
      { from: "bot", text: "Hola" },
      { from: "persona", text: "y".repeat(300) },
      { from: "bot", text: "x".repeat(120) },
    ]);
  });

  it("descarta filas sin texto", async () => {
    const { db } = fakeDb([
      { direction: "in", text: null },
      { direction: "out", text: "" },
      { direction: "in", text: "hola" },
    ]);
    expect(await loadRecentContext(db, "c1")).toEqual([{ from: "persona", text: "hola" }]);
  });

  it("si la consulta falla devuelve []", async () => {
    const { db } = fakeDb([], true);
    expect(await loadRecentContext(db, "c1")).toEqual([]);
  });
});

describe("fix round 1", () => {
  it("aplica gte solo si se pasa since", async () => {
    const a = fakeDb([]);
    await loadRecentContext(a.db, "c1");
    expect(a.calls.gte).toBeUndefined();
    const b = fakeDb([]);
    await loadRecentContext(b.db, "c1", 6, "2026-01-01T00:00:00Z");
    expect(b.calls.gte).toEqual(["created_at", "2026-01-01T00:00:00Z"]);
  });

  it("descarta filas con el placeholder y direcciones desconocidas", async () => {
    const { db } = fakeDb([
      { direction: "in", text: "[dato de salud omitido]" },
      { direction: "out", text: "[dato de salud omitido]" },
      { direction: "sys", text: "algo" },
      { direction: "in", text: "hola" },
    ]);
    expect(await loadRecentContext(db, "c1")).toEqual([{ from: "persona", text: "hola" }]);
  });

  it("no deja sustitutos sueltos al cortar emojis", async () => {
    const { db } = fakeDb([
      { direction: "in", text: "😀".repeat(400) },
      { direction: "out", text: "😀".repeat(200) },
    ]);
    const r = await loadRecentContext(db, "c1");
    for (const l of r) expect(l.text.isWellFormed()).toBe(true);
    expect(Array.from(r[0].text)).toHaveLength(120);
    expect(Array.from(r[1].text)).toHaveLength(300);
  });

  it("acota limit entre 1 y 20", async () => {
    const a = fakeDb([]);
    await loadRecentContext(a.db, "c1", 0);
    expect(a.calls.limit).toEqual([1]);
    const b = fakeDb([]);
    await loadRecentContext(b.db, "c1", 999);
    expect(b.calls.limit).toEqual([20]);
  });
});

describe("CONTEXT_STATES", () => {
  it("solo los estados permitidos, sin pasos de salud", () => {
    expect([...CONTEXT_STATES].sort()).toEqual(
      ["asoc_estado", "consentimiento", "consulta_tema", "consultas", "guias", "menu", "ofrecer_humano", "otra_consulta"],
    );
  });
});
