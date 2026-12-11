import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  saveDraftField,
  readDraft,
  createSigningToken,
  loadDraftByToken,
  consumeDraft,
  claimDraft,
  releaseDraft,
  findExistingApplicant,
  tokenAccess,
  verifyAccessCode,
} from "./borrador";

type Row = Record<string, unknown>;
type Res = { data: Row[] | null; error: null };
type Builder = {
  select: () => Builder;
  insert: (p: Row) => Builder;
  update: (p: Row) => Builder;
  eq: (c: string, v: unknown) => Builder;
  is: (c: string, v: unknown) => Builder;
  gt: (c: string, v: string) => Builder;
  neq: (c: string, v: unknown) => Builder;
  in: (c: string, v: unknown[]) => Builder;
  limit: () => Builder;
  maybeSingle: () => Promise<{ data: Row | null; error: null }>;
  then: <A, B = never>(ok?: (v: Res) => A | PromiseLike<A>, ko?: (e: unknown) => B | PromiseLike<B>) => Promise<A | B>;
};
type FakeDb = Parameters<typeof readDraft>[0];

function fakeDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {
    asociacion_borradores: [],
    members: [],
    leads: [],
    ...seed,
  };
  let n = 0;
  const from = (t: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let op: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    const run = () => {
      const rows = tables[t].filter((r) => filters.every((f) => f(r)));
      if (op === "insert") {
        tables[t].push({ id: `id${++n}`, ...payload });
        return { data: null, error: null };
      }
      if (op === "update") {
        rows.forEach((r) => Object.assign(r, payload));
        return { data: rows.map((r) => ({ ...r })), error: null };
      }
      return { data: rows.map((r) => ({ ...r })), error: null };
    };
    const b: Builder = {
      select: () => b,
      insert: (p: Row) => ((op = "insert"), (payload = p), b),
      update: (p: Row) => ((op = "update"), (payload = p), b),
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b),
      gt: (c: string, v: string) => (filters.push((r) => String(r[c]) > v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b),
      limit: () => b,
      maybeSingle: async () => {
        const res = run();
        return { data: (res.data as Row[])[0] ?? null, error: null };
      },
      then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
    };
    return b;
  };
  const db = { from } as unknown as FakeDb;
  return { db, tables };
}

const T0 = new Date("2026-12-01T10:00:00Z");
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

describe("borradores", () => {
  it("guarda y lee campos", async () => {
    const { db } = fakeDb();
    await saveDraftField(db, "c1", "nombre", "Ana");
    await saveDraftField(db, "c1", "dni", "123");
    expect(await readDraft(db, "c1")).toEqual({ nombre: "Ana", dni: "123" });
    expect(await readDraft(db, "otra")).toEqual({});
  });

  it("guarda solo el hash, no el token", async () => {
    const { db, tables } = fakeDb();
    const r = await createSigningToken(db, "c1", T0);
    if (!r.ok) throw new Error("x");
    const row = tables.asociacion_borradores[0];
    expect(row.token_hash).not.toBe(r.token);
    expect(row.token_hash).toBe(createHash("sha256").update(r.token).digest("hex"));
    expect(r.expiresAt.getTime()).toBe(T0.getTime() + 48 * 3600_000);
    expect(JSON.stringify(row)).not.toContain(r.token);
  });

  it("un segundo token invalida el primero", async () => {
    const { db } = fakeDb();
    await saveDraftField(db, "c1", "nombre", "Ana");
    const a = await createSigningToken(db, "c1", T0);
    const b = await createSigningToken(db, "c1", min(T0, 1));
    if (!a.ok || !b.ok) throw new Error("x");
    expect(await loadDraftByToken(db, a.token, min(T0, 2))).toBeNull();
    expect(await loadDraftByToken(db, b.token, min(T0, 2))).toEqual({
      conversationId: "c1",
      data: { nombre: "Ana" },
    });
  });

  it("max 3 por hora; el cuarto falla y luego vuelve a andar", async () => {
    const { db } = fakeDb();
    for (let i = 0; i < 3; i++) {
      expect((await createSigningToken(db, "c1", min(T0, i))).ok).toBe(true);
    }
    expect(await createSigningToken(db, "c1", min(T0, 10))).toEqual({
      ok: false,
      error: "demasiados_links",
    });
    expect((await createSigningToken(db, "c1", min(T0, 61))).ok).toBe(true);
    // ventana reiniciada con cuenta 1: caben 2 mas
    expect((await createSigningToken(db, "c1", min(T0, 62))).ok).toBe(true);
    expect((await createSigningToken(db, "c1", min(T0, 63))).ok).toBe(true);
    expect((await createSigningToken(db, "c1", min(T0, 64))).ok).toBe(false);
  });

  it("vencido, usado, desconocido o malformado -> null", async () => {
    const { db } = fakeDb();
    const r = await createSigningToken(db, "c1", T0);
    if (!r.ok) throw new Error("x");
    const exp = new Date(T0.getTime() + 48 * 3600_000);
    expect(await loadDraftByToken(db, r.token, new Date(exp.getTime() - 1000))).not.toBeNull();
    expect(await loadDraftByToken(db, r.token, exp)).toBeNull();
    expect(await loadDraftByToken(db, r.token, new Date(exp.getTime() + 1000))).toBeNull();
    expect(await loadDraftByToken(db, "desconocido", T0)).toBeNull();
    expect(await loadDraftByToken(db, "", T0)).toBeNull();
    await consumeDraft(db, "c1");
    expect(await loadDraftByToken(db, r.token, min(T0, 1))).toBeNull();
  });

  it("consume borra datos y hash, marca used_at", async () => {
    const { db, tables } = fakeDb();
    await saveDraftField(db, "c1", "nombre", "Ana");
    await createSigningToken(db, "c1", T0);
    await consumeDraft(db, "c1");
    const row = tables.asociacion_borradores[0];
    expect(row.data).toEqual({});
    expect(row.token_hash).toBeNull();
    expect(row.used_at).toBeTruthy();
  });

  it("guardar sobre fila usada la resetea y conserva contadores", async () => {
    const { db, tables } = fakeDb();
    await saveDraftField(db, "c1", "nombre", "Ana");
    await createSigningToken(db, "c1", T0);
    await consumeDraft(db, "c1");
    await saveDraftField(db, "c1", "nombre", "Beto");
    const row = tables.asociacion_borradores[0];
    expect(row.data).toEqual({ nombre: "Beto" });
    expect(row.used_at).toBeNull();
    expect(row.token_hash).toBeNull();
    expect(row.expires_at).toBeNull();
    expect(row.links_issued).toBe(1);
    expect(row.links_window_start).toBeTruthy();
  });

  it("findExistingApplicant", async () => {
    const { db } = fakeDb({
      members: [{ dni: "111" }],
      leads: [
        { dni: "222", status: "nuevo" },
        { dni: "333", status: "fuera" },
      ],
    });
    expect(await findExistingApplicant(db, "111")).toBe("socio");
    expect(await findExistingApplicant(db, "11.1")).toBe("socio");
    expect(await findExistingApplicant(db, "222")).toBe("lead_abierto");
    expect(await findExistingApplicant(db, "333")).toBeNull();
    expect(await findExistingApplicant(db, "999")).toBeNull();
    expect(await findExistingApplicant(db, "abc")).toBeNull();
  });

  it("findExistingApplicant encuentra leads con DNI con puntos o espacios", async () => {
    const { db } = fakeDb({
      leads: [
        { dni: "12.345.678", status: "nuevo" },
        { dni: "23 456 789", status: "nuevo" },
        { dni: "34.567.890", status: "fuera" },
      ],
    });
    expect(await findExistingApplicant(db, "12345678")).toBe("lead_abierto");
    expect(await findExistingApplicant(db, "23.456.789")).toBe("lead_abierto");
    expect(await findExistingApplicant(db, "34567890")).toBeNull();
  });
});

describe("claimDraft / releaseDraft", () => {
  async function setup() {
    const { db, tables } = fakeDb();
    await saveDraftField(db, "c1", "nombre", "Ana");
    const t = await createSigningToken(db, "c1", T0);
    if (!t.ok) throw new Error("x");
    return { db, tables, token: t.token };
  }
  it("malformado / inventado -> null", async () => {
    const { db } = await setup();
    expect(await claimDraft(db, "x", T0)).toBeNull();
    expect(await claimDraft(db, "inventado".padEnd(30, "z"), T0)).toBeNull();
  });
  it("válido -> datos; segunda llamada -> null", async () => {
    const { db, token } = await setup();
    expect(await claimDraft(db, token, min(T0, 5))).toEqual({ conversationId: "c1", data: { nombre: "Ana" } });
    expect(await claimDraft(db, token, min(T0, 5))).toBeNull();
  });
  it("vencido -> null", async () => {
    const { db, token } = await setup();
    expect(await claimDraft(db, token, min(T0, 49 * 60))).toBeNull();
  });
  it("releaseDraft devuelve el claim", async () => {
    const { db, token } = await setup();
    await claimDraft(db, token, min(T0, 5));
    await releaseDraft(db, "c1");
    expect(await claimDraft(db, token, min(T0, 6))).not.toBeNull();
  });
});

describe("código de ingreso", () => {
  const nuevo = async () => {
    const { db, tables } = fakeDb();
    await saveDraftField(db, "c1", "nombre", "Ana");
    const r = await createSigningToken(db, "c1", T0, { withCode: true });
    if (!r.ok || !r.code) throw new Error("x");
    return { db, tables, token: r.token, code: r.code };
  };

  it("genera 6 dígitos y guarda solo el hash", async () => {
    const { tables, code, token } = await nuevo();
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(tables.asociacion_borradores[0])).not.toContain(code);
    expect(JSON.stringify(tables.asociacion_borradores[0])).not.toContain(token);
  });

  it("sin pedir código, el link no lo necesita", async () => {
    const { db } = fakeDb();
    const r = await createSigningToken(db, "c1", T0);
    if (!r.ok) throw new Error("x");
    expect(r.code).toBeUndefined();
    expect(await tokenAccess(db, r.token, min(T0, 1))).toEqual({ valid: true, needsCode: false });
  });

  it("el borrador solo se carga y se reclama con el código correcto", async () => {
    const { db, token, code } = await nuevo();
    expect(await tokenAccess(db, token, min(T0, 1))).toEqual({ valid: true, needsCode: true });
    expect(await loadDraftByToken(db, token, min(T0, 1))).toBeNull();
    expect(await loadDraftByToken(db, token, min(T0, 1), "000000")).toBeNull();
    expect(await claimDraft(db, token, min(T0, 1), "000000")).toBeNull();
    expect(await loadDraftByToken(db, token, min(T0, 1), code)).toEqual({ conversationId: "c1", data: { nombre: "Ana" } });
    expect(await claimDraft(db, token, min(T0, 1), code)).not.toBeNull();
    expect(await claimDraft(db, token, min(T0, 2), code)).toBeNull(); // un solo uso
  });

  it("5 códigos incorrectos anulan el link", async () => {
    const { db, token, code } = await nuevo();
    for (let i = 0; i < 4; i++) expect(await verifyAccessCode(db, token, "000000", min(T0, 1))).toBe("incorrecto");
    expect(await verifyAccessCode(db, token, "000000", min(T0, 1))).toBe("bloqueado");
    expect(await verifyAccessCode(db, token, code, min(T0, 2))).toBe("bloqueado");
    expect(await tokenAccess(db, token, min(T0, 2))).toEqual({ valid: false, needsCode: false });
  });

  it("el código correcto deja pasar", async () => {
    const { db, token, code } = await nuevo();
    expect(await verifyAccessCode(db, token, code, min(T0, 1))).toBe("ok");
  });
});
