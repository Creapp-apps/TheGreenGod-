import { describe, expect, it, vi } from "vitest";
import { findApplicantByPhone } from "./solicitante";

type Row = Record<string, unknown>;
type FakeDb = Parameters<typeof findApplicantByPhone>[0];

/** Admin client en memoria: select/eq/neq/ilike/limit/maybeSingle/then. */
function fakeDb(tables: Record<string, Row[]>, failOn?: string): FakeDb {
  const from = (t: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const run = () =>
      failOn === t
        ? { data: null, error: { message: "boom 5491133445566" } }
        : { data: (tables[t] ?? []).filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r })), error: null };
    const b = {
      select: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      ilike: (c: string, p: string) => {
        const re = new RegExp(`^${p.replace(/%/g, ".*")}$`, "i");
        filters.push((r) => re.test(String(r[c] ?? "")));
        return b;
      },
      limit: () => b,
      maybeSingle: async () => {
        const res = run();
        return { data: (res.data as Row[] | null)?.[0] ?? null, error: res.error };
      },
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, ko),
    };
    return b;
  };
  return { from } as unknown as FakeDb;
}

const WA = "5491133445566";

describe("findApplicantByPhone", () => {
  it.each(["5491133445566", "541133445566", "+54 9 11 3344-5566", "11 3344 5566"])(
    "encuentra al mismo socio guardado como %s",
    async (stored) => {
      const db = fakeDb({
        contacts: [{ id: "c1", display_name: "Ana García", phone: stored }],
        members: [{ id: "m1", contact_id: "c1", status: "baja" }],
        leads: [],
      });
      expect(await findApplicantByPhone(db, WA)).toEqual({ kind: "socio", nombre: "Ana" });
    },
  );

  it.each(["011 15 3344-5566", "0111533445566", "(011) 15-3344-5566", "11 15 3344 5566"])(
    "reconoce el celular con 15 guardado como %s",
    async (stored) => {
      const db = fakeDb({
        contacts: [{ id: "c1", display_name: "Ana García", phone: stored }],
        members: [{ id: "m1", contact_id: "c1", status: "activo" }],
        leads: [],
      });
      expect(await findApplicantByPhone(db, WA)).toEqual({ kind: "socio", nombre: "Ana" });
    },
  );

  it.each(["0221 15 3344-5566", "223 15 3344 5566", "15 3344 5566", "3344 5566"])(
    "no matchea otra característica con los mismos 8 dígitos locales (%s)",
    async (stored) => {
      const db = fakeDb({
        contacts: [{ id: "c1", display_name: "Ana", phone: stored }],
        members: [{ id: "m1", contact_id: "c1", status: "activo" }],
      });
      expect(await findApplicantByPhone(db, WA)).toBeNull();
    },
  );

  it("no confunde números distintos", async () => {
    const db = fakeDb({
      contacts: [{ id: "c1", display_name: "Ana", phone: "113364353532" }],
      members: [{ id: "m1", contact_id: "c1", status: "activo" }],
    });
    expect(await findApplicantByPhone(db, WA)).toBeNull();
  });

  it("lead abierto; lead 'fuera' no cuenta", async () => {
    const base = { contacts: [{ id: "c1", display_name: "", phone: "11 3344 5566" }], members: [] };
    expect(await findApplicantByPhone(fakeDb({ ...base, leads: [{ contact_id: "c1", status: "nuevo", channel_source: "asociacion" }] }), WA)).toEqual({
      kind: "lead_abierto",
      nombre: null,
    });
    expect(await findApplicantByPhone(fakeDb({ ...base, leads: [{ contact_id: "c1", status: "fuera", channel_source: "asociacion" }] }), WA)).toBeNull();
  });

  it.each(["whatsapp", "web", null])("un lead de origen %s no cuenta como solicitud de asociación", async (src) => {
    const db = fakeDb({
      contacts: [{ id: "c1", display_name: "Ana", phone: "11 3344 5566" }],
      members: [],
      leads: [{ contact_id: "c1", status: "nuevo", channel_source: src }],
    });
    expect(await findApplicantByPhone(db, WA)).toBeNull();
  });

  it("entre varios contactos prefiere el socio", async () => {
    const db = fakeDb({
      contacts: [
        { id: "c1", display_name: "Lead Uno", phone: WA },
        { id: "c2", display_name: "Socio Dos", phone: "+54 9 11 3344-5566" },
      ],
      leads: [{ contact_id: "c1", status: "nuevo", channel_source: "asociacion" }],
      members: [{ contact_id: "c2", status: "activo" }],
    });
    expect(await findApplicantByPhone(db, WA)).toEqual({ kind: "socio", nombre: "Socio" });
  });

  it("error de base: null y se registra sin datos", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = fakeDb({ contacts: [] }, "contacts");
    expect(await findApplicantByPhone(db, WA)).toBeNull();
    expect(JSON.stringify(err.mock.calls)).not.toContain("5491133445566");
    err.mockRestore();
  });

  it("teléfono inválido o corto: null", async () => {
    expect(await findApplicantByPhone(fakeDb({ contacts: [] }), "abc")).toBeNull();
    expect(await findApplicantByPhone(fakeDb({ contacts: [] }), "12345")).toBeNull();
  });
});
