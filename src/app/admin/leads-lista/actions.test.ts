import { beforeEach, describe, expect, test, vi } from "vitest";

type Call = [string, unknown[]];
const h = vi.hoisted(() => ({
  calls: [] as [string, unknown[]][],
  tables: [] as string[],
  results: {} as Record<string, unknown>,
  userId: "u1" as string | null,
}));

function builder(table: string) {
  const b: Record<string, unknown> = {};
  const result = () => h.results[table] ?? { data: [], error: null, count: 0 };
  for (const m of ["select", "eq", "is", "or", "order", "range"]) {
    b[m] = (...args: unknown[]) => {
      h.calls.push([`${table}.${m}`, args]);
      return b;
    };
  }
  b.maybeSingle = async () => result();
  b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
  return b;
}

vi.mock("@/lib/auth/roles", () => ({ requireRole: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.userId ? { id: h.userId } : null } }) },
    from: (t: string) => {
      h.tables.push(t);
      return builder(t);
    },
  }),
}));

import { requireRole } from "@/lib/auth/roles";
import { getAssignableUsers, getLeadDetail, getLeads } from "./actions";

const find = (name: string) => h.calls.filter((c: Call) => c[0] === name);

describe("getLeads", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = { leads: { data: [], error: null, count: 0 } };
    h.userId = "u1";
  });

  test("requiere rol agente, count exact, sin notes, orden estable", async () => {
    await getLeads({ page: 1 });
    expect(requireRole).toHaveBeenCalledWith("agente");
    const [sel] = find("leads.select");
    expect(sel[1][0]).not.toMatch(/notes/);
    expect(sel[1][0]).toMatch(/assignee:profiles!leads_assigned_to_fkey\(id,full_name\)/);
    expect(sel[1][1]).toEqual({ count: "exact" });
    expect(find("leads.order").map((c: Call) => c[1][0])).toEqual(["created_at", "id"]);
    expect(find("leads.range")[0][1]).toEqual([0, 24]);
  });

  test("page 2 -> range 25..49", async () => {
    const res = await getLeads({ page: 2 });
    expect(find("leads.range")[0][1]).toEqual([25, 49]);
    expect(res).toMatchObject({ page: 2, pageSize: 25, total: 0 });
  });

  test("filtros eq", async () => {
    await getLeads({ page: 1, channel: "web", status: "nuevo", classification: "calificado" });
    const eqs = find("leads.eq").map((c: Call) => c[1]);
    expect(eqs).toContainEqual(["channel_source", "web"]);
    expect(eqs).toContainEqual(["status", "nuevo"]);
    expect(eqs).toContainEqual(["classification", "calificado"]);
  });

  test("assigned none / me / uuid", async () => {
    await getLeads({ page: 1, assigned: "none" });
    expect(find("leads.is")[0][1]).toEqual(["assigned_to", null]);
    h.calls.length = 0;
    await getLeads({ page: 1, assigned: "me" });
    expect(find("leads.eq").map((c: Call) => c[1])).toContainEqual(["assigned_to", "u1"]);
    h.calls.length = 0;
    await getLeads({ page: 1, assigned: "abc-uuid" });
    expect(find("leads.eq").map((c: Call) => c[1])).toContainEqual(["assigned_to", "abc-uuid"]);
  });

  test("q -> ilike sobre contacts con inner join y referencedTable", async () => {
    await getLeads({ page: 1, q: "ju,an*_" });
    const [sel] = find("leads.select");
    expect(sel[1][0]).toMatch(/[^:]contacts!inner\(/);
    const [or] = find("leads.or");
    expect(or[1][0]).toMatch(/display_name\.ilike\.\*ju an\*/);
    expect(or[1][0]).toMatch(/email\.ilike/);
    expect(or[1][0]).toMatch(/phone\.ilike/);
    expect(or[1][1]).toEqual({ referencedTable: "contacts" });
    expect(sel[1][0]).not.toMatch(/contact:/);
  });

  test("sin q usa join externo (no excluye leads sin contacto)", async () => {
    await getLeads({ page: 1 });
    expect(find("leads.select")[0][1][0]).not.toMatch(/!inner/);
    expect(find("leads.or")).toHaveLength(0);
  });

  test("mapea a LeadRow con fallbacks null", async () => {
    h.results.leads = {
      data: [
        { id: "l1", status: "nuevo", classification: null, channel_source: null, created_at: "t", contacts: null, assignee: null, converted_member_id: null },
      ],
      error: null,
      count: 51,
    };
    const res = await getLeads({ page: 1 });
    expect(res.total).toBe(51);
    expect(res.rows[0]).toEqual({
      id: "l1", status: "nuevo", classification: null, channel_source: null,
      created_at: "t", contact: null, assignee: null, converted_member_id: null,
    });
  });
});

describe("errores", () => {
  test("getLeads con error devuelve vacío y loguea", async () => {
    h.calls.length = 0;
    h.results = { leads: { data: null, error: { message: "boom" }, count: null } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await getLeads({ page: 1 });
    expect(res.rows).toEqual([]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("getAssignableUsers", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.results = { profiles: { data: [{ id: "p1", full_name: "Ana" }], error: null } };
  });
  test("selecciona id,full_name ordenado", async () => {
    const res = await getAssignableUsers();
    expect(find("profiles.select")[0][1]).toEqual(["id,full_name"]);
    expect(find("profiles.order")[0][1][0]).toBe("full_name");
    expect(res).toEqual([{ id: "p1", full_name: "Ana" }]);
  });
});

describe("getLeadDetail", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = {
      leads: { data: { id: "l1", status: "nuevo", contact_id: "c1", notes: "DNI 1", contact: { display_name: "Ana", phone: null, email: null } }, error: null },
      consents: { data: [{ kind: "datos", accepted_at: "t" }], error: null },
      lead_events: { data: [{ kind: "nota", data: {}, created_at: "t", actor: { full_name: "Seba" } }], error: null },
    };
  });
  test("trae lead + consents + lead_events", async () => {
    const d = await getLeadDetail("l1");
    expect(requireRole).toHaveBeenCalledWith("agente");
    expect(h.tables).toEqual(expect.arrayContaining(["leads", "consents", "lead_events"]));
    expect(find("consents.eq")[0][1]).toEqual(["contact_id", "c1"]);
    expect(find("lead_events.eq")[0][1]).toEqual(["lead_id", "l1"]);
    expect(find("lead_events.order")[0][1]).toEqual(["created_at", { ascending: true }]);
    expect(d?.consents).toHaveLength(1);
    expect(d?.events[0].actor?.full_name).toBe("Seba");
    expect(d?.notes).toBe("DNI 1");
  });
  test("lead inexistente -> null", async () => {
    h.results.leads = { data: null, error: null };
    expect(await getLeadDetail("x")).toBeNull();
  });
  test("sin contact_id no consulta consents", async () => {
    h.results.leads = { data: { id: "l1", status: "nuevo", contact_id: null, notes: null, contact: null }, error: null };
    const d = await getLeadDetail("l1");
    expect(h.tables).not.toContain("consents");
    expect(d?.consents).toEqual([]);
  });
});
