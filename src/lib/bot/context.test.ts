import { describe, expect, it } from "vitest";
import { CONTEXT_STATES, loadRecentContext } from "./context";

type Row = { direction: string; text: string | null };

// Falso mínimo de la cadena from().select().eq().order().limit().
function fakeDb(rows: Row[], fail = false) {
  const calls: Record<string, unknown[]> = {};
  const chain = {
    select: (...a: unknown[]) => ((calls.select = a), chain),
    eq: (...a: unknown[]) => ((calls.eq = a), chain),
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

describe("CONTEXT_STATES", () => {
  it("solo los seis estados permitidos, sin pasos de salud", () => {
    expect([...CONTEXT_STATES].sort()).toEqual(
      ["asoc_estado", "consentimiento", "consulta_tema", "consultas", "guias", "menu"],
    );
  });
});
