import { afterAll, beforeEach, describe, expect, test, vi } from "vitest";

type Call = [string, unknown[]];
const h = vi.hoisted(() => ({
  calls: [] as [string, unknown[]][],
  tables: [] as string[],
  results: {} as Record<string, unknown>,
}));

function builder(table: string) {
  const b: Record<string, unknown> = {};
  let mode = "";
  const result = () =>
    h.results[`${table}.${mode}`] ?? h.results[table] ?? { data: [], error: null, count: 0 };
  for (const m of ["select", "eq", "is", "or", "order", "range", "update", "insert", "delete", "in"]) {
    b[m] = (...args: unknown[]) => {
      h.calls.push([`${table}.${m}`, args]);
      if (m === "update" || m === "insert" || m === "delete") mode = m;
      return b;
    };
  }
  b.maybeSingle = async () => result();
  b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const L1 = "33333333-3333-4333-8333-333333333331";
const P9 = "44444444-4444-4444-8444-444444444449";
const roleState = vi.hoisted(() => ({ deny: false, perms: [] as string[], dbIds: [] as string[], fake: null as unknown }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    roleState.perms.push(p);
    if (roleState.deny) throw new Error("NEXT_REDIRECT");
    return { id: "u1", tenantId: "11111111-1111-4111-8111-111111111111", role: "presidente", active: true };
  }),
}));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    roleState.dbIds.push(id);
    return roleState.fake ?? {
      from: (t: string) => {
        h.tables.push(t);
        return builder(t);
      },
    };
  },
}));

import { requirePermission } from "@/lib/auth/roles";
import { revalidatePath } from "next/cache";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import { addLeadNote, assignLead, getAssignableUsers, getLeadDetail, deleteLead, getLeadDrawerData, getLeads, setLeadStatus, updateLead } from "./actions";

const find = (name: string) => h.calls.filter((c: Call) => c[0] === name);

describe("getLeads", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = { leads: { data: [], error: null, count: 0 } };
  });

  test("requiere rol agente, count exact, sin notes, orden estable", async () => {
    await getLeads({ page: 1 });
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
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
    await getLeads({ page: 1, channel: "web", status: "nuevo" });
    const eqs = find("leads.eq").map((c: Call) => c[1]);
    expect(eqs).toContainEqual(["channel_source", "web"]);
    expect(eqs).toContainEqual(["status", "nuevo"]);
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
        { id: L1, status: "nuevo", channel_source: null, created_at: "t", contacts: null, assignee: null, converted_member_id: null },
      ],
      error: null,
      count: 51,
    };
    const res = await getLeads({ page: 1 });
    expect(res.total).toBe(51);
    expect(res.rows[0]).toEqual({
      id: L1, status: "nuevo", channel_source: null,
      created_at: "t", contact: null, assignee: null, converted_member_id: null,
    });
  });
});

describe("getLeads contacto poblado", () => {
  test("mapea contacts -> contact", async () => {
    const contacts = { display_name: "Ana", phone: "1", email: "a@b.c" };
    h.calls.length = 0;
    h.results = {
      leads: { data: [{ id: L1, status: "nuevo", created_at: "t", contacts, assignee: { id: "p1", full_name: "Seba" }, converted_member_id: null }], error: null, count: 1 },
    };
    const res = await getLeads({ page: 1 });
    expect(res.rows[0].contact).toEqual(contacts);
    expect(res.rows[0].assignee).toEqual({ id: "p1", full_name: "Seba" });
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
    expect(find("profiles.in")[0][1]).toEqual(["role", ["presidente", "administracion", "admin", "agente"]]);
    expect(res).toEqual([{ id: "p1", full_name: "Ana" }]);
  });
});

describe("getLeadDetail", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = {
      leads: { data: { id: L1, status: "nuevo", contact_id: "c1", notes: "DNI 1", contact: { display_name: "Ana", phone: null, email: null } }, error: null },
      consents: { data: [{ kind: "datos", accepted_at: "t" }], error: null },
      lead_events: { data: [{ kind: "nota", data: {}, created_at: "t", actor: { full_name: "Seba" } }], error: null },
    };
  });
  test("trae lead + consents + lead_events", async () => {
    const d = await getLeadDetail(L1);
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
    expect(h.tables).toEqual(expect.arrayContaining(["leads", "consents", "lead_events"]));
    expect(find("consents.eq")[0][1]).toEqual(["contact_id", "c1"]);
    expect(find("lead_events.eq")[0][1]).toEqual(["lead_id", L1]);
    expect(find("lead_events.order")[0][1]).toEqual(["created_at", { ascending: true }]);
    expect(d?.consents).toHaveLength(1);
    expect(d?.events[0].actor?.full_name).toBe("Seba");
    expect(d?.notes).toBe("DNI 1");
  });
  test("trae cuándo firmó la solicitud de membresía (lead_firmas), sin la firma ni el texto", async () => {
    h.results.lead_firmas = { data: { firmada_at: "2026-12-18T15:00:00Z" }, error: null };
    const d = await getLeadDetail(L1);
    expect(d?.solicitud_firmada_at).toBe("2026-12-18T15:00:00Z");
    expect(find("lead_firmas.select")[0][1]).toEqual(["firmada_at"]);
    expect(find("lead_firmas.eq").map((c: Call) => c[1])).toEqual([["lead_id", L1], ["kind", "solicitud_alta"]]);
  });
  test("sin solicitud firmada (o sin la migración 0099 aplicada) el detalle igual se arma", async () => {
    h.results.lead_firmas = { data: null, error: { message: "relation does not exist" } };
    const d = await getLeadDetail(L1);
    expect(d?.solicitud_firmada_at).toBeNull();
    expect(d?.id).toBe(L1);
  });
  test("lead inexistente -> null", async () => {
    h.results.leads = { data: null, error: null };
    expect(await getLeadDetail("x")).toBeNull();
  });
  test("sin contact_id no consulta consents", async () => {
    h.results.leads = { data: { id: L1, status: "nuevo", contact_id: null, notes: null, contact: null }, error: null };
    const d = await getLeadDetail(L1);
    expect(h.tables).not.toContain("consents");
    expect(d?.consents).toEqual([]);
  });
});

describe("mutaciones", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = {};
    vi.mocked(revalidatePath).mockClear();
  });
  const inserts = () => find("lead_events.insert");
  const updates = () => find("leads.update");

  describe("assignLead", () => {
    test("no se asigna a quien no opera la bandeja (médico, tesorería, inexistente)", async () => {
      h.results["profiles"] = { data: { role: "medico" }, error: null };
      h.results["leads.update"] = { data: [{ id: L1 }], error: null };
      expect(await assignLead(L1, P9)).toEqual({ ok: false, error: "destino_invalido" });
      expect(updates()).toHaveLength(0);
      h.results["profiles"] = { data: null, error: null };
      expect((await assignLead(L1, P9)).ok).toBe(false);
    });
    test("ok: update + evento con actor de sesion", async () => {
      h.results["profiles"] = { data: { role: "administracion" }, error: null };
      h.results["leads.update"] = { data: [{ id: L1 }], error: null };
      const res = await assignLead(L1, P9);
      expect(requirePermission).toHaveBeenCalledWith("bandeja");
      expect(res).toEqual({ ok: true });
      expect(updates()[0][1]).toEqual([{ assigned_to: P9 }]);
      expect(inserts()[0][1]).toEqual([
        { lead_id: L1, actor_id: "u1", kind: "asignacion", data: { assigned_to: P9 } },
      ]);
      expect(revalidatePath).toHaveBeenCalledWith("/admin/leads");
    });
    test("0 filas -> error sin evento", async () => {
      h.results["profiles"] = { data: { role: "administracion" }, error: null };
      h.results["leads.update"] = { data: [], error: null };
      const res = await assignLead(L1, P9);
      expect(res.ok).toBe(false);
      expect(res.error).toBeTruthy();
      expect(inserts()).toHaveLength(0);
    });
    test("userId null desasigna", async () => {
      h.results["leads.update"] = { data: [{ id: L1 }], error: null };
      await assignLead(L1, null);
      expect(updates()[0][1]).toEqual([{ assigned_to: null }]);
      expect(inserts()[0][1][0]).toMatchObject({ data: { assigned_to: null } });
    });
    test("lead de otra ONG (no aparece para la sesión) -> no_encontrado sin update ni evento", async () => {
      h.results["profiles"] = { data: { role: "administracion" }, error: null };
      h.results["leads"] = { data: null, error: null };
      expect(await assignLead(L1, P9)).toEqual({ ok: false, error: "no_encontrado" });
      expect(updates()).toHaveLength(0);
      expect(inserts()).toHaveLength(0);
    });
  });

  describe("setLeadStatus", () => {
    const lead = (extra = {}) => ({
      data: { status: "nuevo", converted_member_id: null, ...extra },
      error: null,
    });
    test.each(["socio", "handoff", "inventado"])(
      "rechaza %s sin update ni evento",
      async (st) => {
        h.results.leads = lead();
        const res = await setLeadStatus(L1, st);
        expect(res).toEqual({ ok: false, error: "status_invalido" });
        expect(updates()).toHaveLength(0);
        expect(inserts()).toHaveLength(0);
      },
    );
    test("rechaza lead convertido", async () => {
      h.results.leads = lead({ converted_member_id: "m1" });
      const res = await setLeadStatus(L1, "en_seguimiento");
      expect(res).toEqual({ ok: false, error: "status_invalido" });
      expect(updates()).toHaveLength(0);
      expect(inserts()).toHaveLength(0);
    });
    test("lead inexistente -> error", async () => {
      h.results.leads = { data: null, error: null };
      const res = await setLeadStatus(L1, "en_seguimiento");
      expect(res.ok).toBe(false);
      expect(updates()).toHaveLength(0);
    });
    test("movimiento valido actualiza y loguea from/to", async () => {
      h.results.leads = lead();
      h.results["leads.update"] = { data: [{ id: L1 }], error: null };
      const res = await setLeadStatus(L1, "en_seguimiento");
      expect(res).toEqual({ ok: true });
      expect(updates()[0][1]).toEqual([{ status: "en_seguimiento" }]);
      expect(inserts()[0][1]).toEqual([
        { lead_id: L1, actor_id: "u1", kind: "status", data: { from: "nuevo", to: "en_seguimiento" } },
      ]);
      expect(revalidatePath).toHaveBeenCalledWith("/admin/leads");
    });
    test("update con 0 filas -> error sin evento", async () => {
      h.results.leads = lead();
      h.results["leads.update"] = { data: [], error: null };
      const res = await setLeadStatus(L1, "en_seguimiento");
      expect(res.ok).toBe(false);
      expect(inserts()).toHaveLength(0);
    });
  });

  describe("addLeadNote", () => {
    test.each(["", "   \n "])("texto vacio %j -> texto_vacio", async (t) => {
      const res = await addLeadNote(L1, t);
      expect(res).toEqual({ ok: false, error: "texto_vacio" });
      expect(inserts()).toHaveLength(0);
    });
    test("ok inserta nota (trim) y no toca leads.notes", async () => {
      const res = await addLeadNote(L1, "  hola  ");
      expect(res).toEqual({ ok: true });
      expect(inserts()[0][1]).toEqual([
        { lead_id: L1, actor_id: "u1", kind: "nota", data: { text: "hola" } },
      ]);
      expect(updates()).toHaveLength(0);
      expect(revalidatePath).toHaveBeenCalledWith("/admin/leads");
    });
    test("error de insert -> ok false", async () => {
      h.results["lead_events.insert"] = { data: null, error: { message: "x" } };
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await addLeadNote(L1, "hola");
      expect(res.ok).toBe(false);
      spy.mockRestore();
    });
  });
});

describe("getLeadDrawerData", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = {
      leads: { data: { id: L1, status: "nuevo", contact_id: null, contact: null, assignee: null }, error: null },
      lead_events: { data: [], error: null },
      profiles: { data: [{ id: "u1", full_name: "Ana" }], error: null },
    };
  });
  test("trae detalle y usuarios de la ONG de la sesión, sin rpc", async () => {
    const r = await getLeadDrawerData(L1);
    expect(r.detail).toMatchObject({ id: L1 });
    expect(r.users).toEqual([{ id: "u1", full_name: "Ana" }]);
    expect(h.tables).toEqual(expect.arrayContaining(["leads", "lead_events", "profiles"]));
    expect(h.calls.some(([n]) => n.startsWith("rpc."))).toBe(false);
  });
  test("lead inexistente o id no uuid: detail null", async () => {
    h.results.leads = { data: null, error: null };
    expect((await getLeadDrawerData(L1)).detail).toBeNull();
    expect((await getLeadDrawerData("x")).detail).toBeNull();
  });
});

describe("updateLead", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = {
      leads: { data: { contact_id: "c1" }, error: null },
      "leads.update": { data: [{ id: L1 }], error: null },
      "contacts.update": { data: null, error: null },
    };
  });
  test("datos inválidos: no escribe", async () => {
    const r = await updateLead(L1, { email: "mal" });
    expect(r).toMatchObject({ ok: false, error: "datos_invalidos" });
    expect(r.fieldErrors?.email).toBeTruthy();
    expect(h.tables).toEqual([]);
  });
  test("actualiza contacto y lead", async () => {
    const r = await updateLead(L1, { display_name: " Ana ", phone: "", dni: "30111222", edad: "34" });
    expect(r).toEqual({ ok: true });
    expect(find("contacts.update")[0][1]).toEqual([{ display_name: "Ana", phone: null, email: null }]);
    const upd = find("leads.update")[0][1][0] as Record<string, unknown>;
    expect(upd).toMatchObject({ dni: "30111222", edad: 34 });
    expect(upd).not.toHaveProperty("display_name");
  });
});

describe("deleteLead", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.results = {};
  });
  const deletes = () => find("leads.delete");
  test("exige rol admin", async () => {
    h.results = { leads: { data: { id: L1, converted_member_id: null }, error: null } };
    await deleteLead(L1);
    expect(requirePermission).toHaveBeenCalledWith("eliminar");
  });
  test("no borra leads ya convertidos a socio", async () => {
    h.results = { leads: { data: { id: L1, converted_member_id: "m1" }, error: null } };
    const r = await deleteLead(L1);
    expect(r.ok).toBe(false);
    expect(deletes()).toHaveLength(0);
  });
  test("borra por getTenantDb de la ONG de la sesión", async () => {
    roleState.dbIds.length = 0;
    h.results = {
      leads: { data: { id: L1, converted_member_id: null }, error: null },
      "leads.delete": { data: [{ id: L1 }], error: null },
    };
    expect(await deleteLead(L1)).toEqual({ ok: true });
    expect(deletes()).toHaveLength(1);
    expect(new Set(roleState.dbIds)).toEqual(new Set([A]));
  });
  test("lead inexistente o id no uuid -> no_encontrado", async () => {
    h.results = { leads: { data: null, error: null } };
    expect(await deleteLead(L1)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await deleteLead("x")).toEqual({ ok: false, error: "no_encontrado" });
    expect(deletes()).toHaveLength(0);
  });
});

describe("aislamiento por ONG (getTenantDb real en modo filter sobre un fetch simulado)", () => {
  let requests: RecordedRequest[];
  let exists: boolean;
  beforeEach(() => {
    roleState.deny = false;
    roleState.perms = [];
    roleState.dbIds = [];
    exists = true;
    const f = fakeRestTenantDb(A, (table, method) => {
      if (!exists) return [];
      if (table === "leads") return method === "GET" ? [{ id: L1, status: "nuevo", converted_member_id: null, contact_id: null }] : [{ id: L1 }];
      if (table === "profiles") return [{ id: P9, role: "administracion", full_name: "Ana" }];
      return [];
    });
    roleState.fake = f.db;
    requests = f.requests;
  });
  afterAll(() => {
    roleState.fake = null;
  });

  test("todas las actions quedan acotadas a A y solo piden getTenantDb(A)", async () => {
    await getLeads({ page: 1 });
    await getAssignableUsers();
    await getLeadDetail(L1);
    await getLeadDrawerData(L1);
    await assignLead(L1, P9);
    await setLeadStatus(L1, "en_seguimiento");
    await addLeadNote(L1, "nota");
    await updateLead(L1, { display_name: "Ana", tenant_id: B } as never);
    await deleteLead(L1);
    assertAllScoped(requests, A);
    expect(new Set(roleState.dbIds)).toEqual(new Set([A]));
    for (const r of requests.filter((x) => x.method === "POST" || x.method === "PATCH")) expect(JSON.stringify(r.body)).not.toContain(B);
  });

  test("lead de B (no existe en A): no_encontrado, sin escrituras", async () => {
    exists = false;
    expect(await assignLead(L1, null)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setLeadStatus(L1, "en_seguimiento")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await addLeadNote(L1, "x")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await updateLead(L1, { display_name: "x" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(await deleteLead(L1)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getLeadDetail(L1)).toBeNull();
    expect(requests.filter((r) => r.method !== "GET")).toEqual([]);
    assertAllScoped(requests, A);
  });

  test("usuario destino de otra ONG -> destino_invalido sin update", async () => {
    const f = fakeRestTenantDb(A, (table) => (table === "leads" ? [{ id: L1 }] : []));
    roleState.fake = f.db;
    expect(await assignLead(L1, P9)).toEqual({ ok: false, error: "destino_invalido" });
    expect(f.requests.filter((r) => r.method !== "GET")).toEqual([]);
  });

  test("la sesión sin permiso se corta antes de pedir datos", async () => {
    roleState.deny = true;
    await expect(deleteLead(L1)).rejects.toThrow("NEXT_REDIRECT");
    expect(roleState.dbIds).toEqual([]);
    expect(requests).toEqual([]);
  });
});
