import { beforeEach, describe, expect, test, vi } from "vitest";

type Call = [string, unknown[]];
const h = vi.hoisted(() => ({
  calls: [] as [string, unknown[]][],
  tables: [] as string[],
  results: {} as Record<string, unknown>,
  userId: "u1" as string | null,
  rpc: { data: null, error: null } as { data: unknown; error: unknown },
}));

function builder(table: string) {
  const b: Record<string, unknown> = {};
  let mode = "";
  const result = () =>
    h.results[`${table}.${mode}`] ?? h.results[table] ?? { data: [], error: null, count: 0 };
  for (const m of ["select", "eq", "is", "or", "order", "range", "update", "insert", "in"]) {
    b[m] = (...args: unknown[]) => {
      h.calls.push([`${table}.${m}`, args]);
      if (m === "update" || m === "insert") mode = m;
      return b;
    };
  }
  b.maybeSingle = async () => result();
  b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
  return b;
}

vi.mock("server-only", () => ({}));
const adminDelete = vi.hoisted(() => ({ result: { data: [{ id: "l1" }], error: null } as { data: unknown; error: unknown }, calls: 0 }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      delete: () => ({
        eq: () => ({ select: async () => { adminDelete.calls++; return adminDelete.result; } }),
      }),
    }),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({})),
  requireUser: vi.fn(async () => ({ id: "u1", email: null })),
}));
const redirectMock = vi.hoisted(() => vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`); }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.userId ? { id: h.userId } : null } }) },
    rpc: async (fn: string, args: unknown) => {
      h.calls.push([`rpc.${fn}`, [args]]);
      return h.rpc;
    },
    from: (t: string) => {
      h.tables.push(t);
      return builder(t);
    },
  }),
}));

import { requirePermission } from "@/lib/auth/roles";
import { revalidatePath } from "next/cache";
import { addLeadNote, assignLead, getAssignableUsers, getLeadDetail, deleteLead, getLeadDrawerData, getLeads, setLeadStatus, updateLead } from "./actions";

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

describe("getLeads contacto poblado", () => {
  test("mapea contacts -> contact", async () => {
    const contacts = { display_name: "Ana", phone: "1", email: "a@b.c" };
    h.calls.length = 0;
    h.results = {
      leads: { data: [{ id: "l1", status: "nuevo", created_at: "t", contacts, assignee: { id: "p1", full_name: "Seba" }, converted_member_id: null }], error: null, count: 1 },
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
      leads: { data: { id: "l1", status: "nuevo", contact_id: "c1", notes: "DNI 1", contact: { display_name: "Ana", phone: null, email: null } }, error: null },
      consents: { data: [{ kind: "datos", accepted_at: "t" }], error: null },
      lead_events: { data: [{ kind: "nota", data: {}, created_at: "t", actor: { full_name: "Seba" } }], error: null },
    };
  });
  test("trae lead + consents + lead_events", async () => {
    const d = await getLeadDetail("l1");
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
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

describe("mutaciones", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.userId = "u1";
    h.results = {};
    vi.mocked(revalidatePath).mockClear();
  });
  const inserts = () => find("lead_events.insert");
  const updates = () => find("leads.update");

  describe("assignLead", () => {
    test("no se asigna a quien no opera la bandeja (médico, tesorería, inexistente)", async () => {
      h.results["profiles"] = { data: { role: "medico" }, error: null };
      h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
      expect(await assignLead("l1", "p9")).toEqual({ ok: false, error: "destino_invalido" });
      expect(updates()).toHaveLength(0);
      h.results["profiles"] = { data: null, error: null };
      expect((await assignLead("l1", "p9")).ok).toBe(false);
    });
    test("ok: update + evento con actor de sesion", async () => {
      h.results["profiles"] = { data: { role: "administracion" }, error: null };
      h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
      const res = await assignLead("l1", "p9");
      expect(requirePermission).toHaveBeenCalledWith("bandeja");
      expect(res).toEqual({ ok: true });
      expect(updates()[0][1]).toEqual([{ assigned_to: "p9" }]);
      expect(inserts()[0][1]).toEqual([
        { lead_id: "l1", actor_id: "u1", kind: "asignacion", data: { assigned_to: "p9" } },
      ]);
      expect(revalidatePath).toHaveBeenCalledWith("/admin/leads");
    });
    test("0 filas -> error sin evento", async () => {
      h.results["profiles"] = { data: { role: "administracion" }, error: null };
      h.results["leads.update"] = { data: [], error: null };
      const res = await assignLead("l1", "p9");
      expect(res.ok).toBe(false);
      expect(res.error).toBeTruthy();
      expect(inserts()).toHaveLength(0);
    });
    test("userId null desasigna", async () => {
      h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
      await assignLead("l1", null);
      expect(updates()[0][1]).toEqual([{ assigned_to: null }]);
      expect(inserts()[0][1][0]).toMatchObject({ data: { assigned_to: null } });
    });
    test("sin sesion -> error sin update", async () => {
      h.results["profiles"] = { data: { role: "administracion" }, error: null };
      h.userId = null;
      const res = await assignLead("l1", "p9");
      expect(res.ok).toBe(false);
      expect(updates()).toHaveLength(0);
    });
  });

  describe("setLeadStatus", () => {
    const lead = (extra = {}) => ({
      data: { status: "nuevo", converted_member_id: null, ...extra },
      error: null,
    });
    test.each(["socio", "calificando", "handoff", "inventado"])(
      "rechaza %s sin update ni evento",
      async (st) => {
        h.results.leads = lead();
        const res = await setLeadStatus("l1", st);
        expect(res).toEqual({ ok: false, error: "status_invalido" });
        expect(updates()).toHaveLength(0);
        expect(inserts()).toHaveLength(0);
      },
    );
    test("rechaza lead convertido", async () => {
      h.results.leads = lead({ converted_member_id: "m1" });
      const res = await setLeadStatus("l1", "en_seguimiento");
      expect(res).toEqual({ ok: false, error: "status_invalido" });
      expect(updates()).toHaveLength(0);
      expect(inserts()).toHaveLength(0);
    });
    test("lead inexistente -> error", async () => {
      h.results.leads = { data: null, error: null };
      const res = await setLeadStatus("l1", "en_seguimiento");
      expect(res.ok).toBe(false);
      expect(updates()).toHaveLength(0);
    });
    test("movimiento valido actualiza y loguea from/to", async () => {
      h.results.leads = lead();
      h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
      const res = await setLeadStatus("l1", "en_seguimiento");
      expect(res).toEqual({ ok: true });
      expect(updates()[0][1]).toEqual([{ status: "en_seguimiento" }]);
      expect(inserts()[0][1]).toEqual([
        { lead_id: "l1", actor_id: "u1", kind: "status", data: { from: "nuevo", to: "en_seguimiento" } },
      ]);
      expect(revalidatePath).toHaveBeenCalledWith("/admin/leads");
    });
    test("update con 0 filas -> error sin evento", async () => {
      h.results.leads = lead();
      h.results["leads.update"] = { data: [], error: null };
      const res = await setLeadStatus("l1", "en_seguimiento");
      expect(res.ok).toBe(false);
      expect(inserts()).toHaveLength(0);
    });
  });

  describe("addLeadNote", () => {
    test.each(["", "   \n "])("texto vacio %j -> texto_vacio", async (t) => {
      const res = await addLeadNote("l1", t);
      expect(res).toEqual({ ok: false, error: "texto_vacio" });
      expect(inserts()).toHaveLength(0);
    });
    test("ok inserta nota (trim) y no toca leads.notes", async () => {
      const res = await addLeadNote("l1", "  hola  ");
      expect(res).toEqual({ ok: true });
      expect(inserts()[0][1]).toEqual([
        { lead_id: "l1", actor_id: "u1", kind: "nota", data: { text: "hola" } },
      ]);
      expect(updates()).toHaveLength(0);
      expect(revalidatePath).toHaveBeenCalledWith("/admin/leads");
    });
    test("error de insert -> ok false", async () => {
      h.results["lead_events.insert"] = { data: null, error: { message: "x" } };
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await addLeadNote("l1", "hola");
      expect(res.ok).toBe(false);
      spy.mockRestore();
    });
  });
});

describe("getLeadDrawerData", () => {
  beforeEach(() => {
    h.calls.length = 0;
    redirectMock.mockClear();
  });
  test("trae detalle y usuarios con UNA sola llamada rpc (sin consultas a tablas)", async () => {
    h.tables.length = 0;
    h.rpc = { data: { detail: { id: "l1" }, users: [{ id: "u1", full_name: "Ana" }] }, error: null };
    const r = await getLeadDrawerData("l1");
    expect(r.detail).toEqual({ id: "l1" });
    expect(r.users).toHaveLength(1);
    expect(h.calls.filter(([n]) => n.startsWith("rpc."))).toEqual([["rpc.lead_drawer", [{ p_lead_id: "l1" }]]]);
    expect(h.tables).toEqual([]);
  });
  test("lead inexistente: detail null", async () => {
    h.rpc = { data: { detail: null, users: [] }, error: null };
    expect((await getLeadDrawerData("x")).detail).toBeNull();
  });
  test("sin perfil de staff (rpc null): acceso denegado", async () => {
    h.rpc = { data: null, error: null };
    await expect(getLeadDrawerData("l1")).rejects.toThrow("REDIRECT:/acceso-denegado");
  });
  test("error de la rpc: lanza", async () => {
    h.rpc = { data: null, error: { message: "boom" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(getLeadDrawerData("l1")).rejects.toThrow("lead_drawer_failed");
    spy.mockRestore();
  });
});

describe("updateLead", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.tables.length = 0;
    h.results = {
      leads: { data: { contact_id: "c1" }, error: null },
      "leads.update": { data: [{ id: "l1" }], error: null },
      "contacts.update": { data: null, error: null },
    };
  });
  test("datos inválidos: no escribe", async () => {
    const r = await updateLead("l1", { email: "mal" });
    expect(r).toMatchObject({ ok: false, error: "datos_invalidos" });
    expect(r.fieldErrors?.email).toBeTruthy();
    expect(h.tables).toEqual([]);
  });
  test("actualiza contacto y lead", async () => {
    const r = await updateLead("l1", { display_name: " Ana ", phone: "", dni: "30111222", edad: "34" });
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
    adminDelete.calls = 0;
    adminDelete.result = { data: [{ id: "l1" }], error: null };
  });
  test("exige rol admin", async () => {
    h.results = { leads: { data: { id: "l1", converted_member_id: null }, error: null } };
    await deleteLead("l1");
    expect(requirePermission).toHaveBeenCalledWith("eliminar");
  });
  test("no borra leads ya convertidos a socio", async () => {
    h.results = { leads: { data: { id: "l1", converted_member_id: "m1" }, error: null } };
    const r = await deleteLead("l1");
    expect(r.ok).toBe(false);
    expect(adminDelete.calls).toBe(0);
  });
  test("borra con service_role", async () => {
    h.results = { leads: { data: { id: "l1", converted_member_id: null }, error: null } };
    expect(await deleteLead("l1")).toEqual({ ok: true });
    expect(adminDelete.calls).toBe(1);
  });
  test("lead inexistente", async () => {
    h.results = { leads: { data: null, error: null } };
    expect(await deleteLead("x")).toEqual({ ok: false, error: "lead_no_encontrado" });
  });
});
