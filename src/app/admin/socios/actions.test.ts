import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const results = vi.hoisted(() => ({} as Record<string, { data?: unknown; error?: { code?: string; message: string } | null }>));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const roleState = vi.hoisted(() => ({ profile: { role: "presidente", doctor_id: null as string | null, active: true } }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: async () => ({}),
  requireAnyPermission: async () => roleState.profile,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const settle = () => {
        const r = results[`${table}.${call.op}`] ?? {};
        return { data: r.data ?? null, error: r.error ?? null };
      };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update", "delete"]) {
        b[m] = (payload?: unknown) => {
          if (m !== "select" || call.op === "select") {
            if (m !== "select") call.op = m;
            if (m !== "select") call.payload = payload;
          }
          return b;
        };
      }
      for (const m of ["eq", "or", "limit", "order", "in"]) {
        b[m] = (...args: unknown[]) => {
          call.filters.push([m, ...args]);
          return b;
        };
      }
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(settle()).then(res, rej);
      return b;
    },
  }),
}));

import { createMember, updateMember, setMemberStatus, listMembers, getMember } from "./actions";

const base = { first_name: "Ana", last_name: "Paz", dni: "30.111.222" };
const dup = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "members_dni_uidx"',
};
const dupContact = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "members_contact_id_key"',
};
const ops = (table: string, op: string) =>
  calls.filter((c) => c.table === table && c.op === op);

beforeEach(() => {
  calls.length = 0;
  for (const k of Object.keys(results)) delete results[k];
});

describe("createMember", () => {
  test("reusa contacto existente sin socio", async () => {
    results["contacts.select"] = { data: [{ id: "c1" }] };
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: "m1" } };
    const r = await createMember({ ...base, email: "a@b.com" });
    expect(r).toEqual({ ok: true, memberId: "m1" });
    expect(ops("contacts", "insert")).toHaveLength(0);
    const ins = ops("members", "insert")[0].payload as Record<string, unknown>;
    expect(ins).toMatchObject({ contact_id: "c1", origin: "directa", dni: "30111222" });
  });

  test("contacto que ya tiene socio -> ya_socio, sin insert", async () => {
    results["contacts.select"] = { data: [{ id: "c1" }] };
    results["members.select"] = { data: { id: "m0" } };
    const r = await createMember({ ...base, phone: "1155" });
    expect(r).toEqual({ ok: false, error: "ya_socio" });
    expect(ops("members", "insert")).toHaveLength(0);
    expect(ops("contacts", "insert")).toHaveLength(0);
  });

  test("crea contacto si no hay match", async () => {
    results["contacts.select"] = { data: [] };
    results["contacts.insert"] = { data: { id: "c9" } };
    results["members.insert"] = { data: { id: "m2" } };
    const r = await createMember({ ...base, email: "x@y.com" });
    expect(r.ok).toBe(true);
    expect(ops("contacts", "insert")).toHaveLength(1);
    expect(
      (ops("members", "insert")[0].payload as Record<string, unknown>).contact_id,
    ).toBe("c9");
  });

  test("DNI duplicado (23505) -> dni_duplicado", async () => {
    results["contacts.select"] = { data: [] };
    results["contacts.insert"] = { data: { id: "c9" } };
    results["members.insert"] = { error: dup };
    expect(await createMember({ ...base, email: "x@y.com" })).toEqual({
      ok: false,
      error: "dni_duplicado",
    });
  });
});

describe("createMember lookup", () => {
  const orFilter = () =>
    ops("contacts", "select")[0]?.filters.find((f) => f[0] === "or");

  test("email solo -> or con email.eq", async () => {
    results["contacts.select"] = { data: [] };
    results["contacts.insert"] = { data: { id: "c9" } };
    results["members.insert"] = { data: { id: "m" } };
    await createMember({ ...base, email: "a@b.com" });
    expect(orFilter()?.[1]).toBe('email.eq."a@b.com"');
  });

  test("phone solo -> or con phone.eq", async () => {
    results["contacts.select"] = { data: [] };
    results["contacts.insert"] = { data: { id: "c9" } };
    results["members.insert"] = { data: { id: "m" } };
    await createMember({ ...base, phone: "1155" });
    expect(orFilter()?.[1]).toBe('phone.eq."1155"');
  });

  test("ninguno -> no se llama or ni lookup", async () => {
    results["contacts.insert"] = { data: { id: "c9" } };
    results["members.insert"] = { data: { id: "m" } };
    await createMember({ ...base });
    expect(ops("contacts", "select")).toHaveLength(0);
  });

  test("error en lookup -> contacto_error, sin crear contacto", async () => {
    results["contacts.select"] = { error: { message: "boom" } };
    expect(await createMember({ ...base, email: "a@b.com" })).toEqual({
      ok: false,
      error: "contacto_error",
    });
    expect(ops("contacts", "insert")).toHaveLength(0);
    expect(ops("members", "insert")).toHaveLength(0);
  });

  test("23505 de contact_id -> ya_socio (no dni_duplicado)", async () => {
    results["contacts.select"] = { data: [] };
    results["contacts.insert"] = { data: { id: "c9" } };
    results["members.insert"] = { error: dupContact };
    expect(await createMember({ ...base, email: "x@y.com" })).toEqual({
      ok: false,
      error: "ya_socio",
    });
  });
});

describe("updateMember", () => {
  test("phone/email/display_name vacíos no tocan contacts", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    const r = await updateMember("m1", { phone: "", email: "  ", display_name: "" });
    expect(r.ok).toBe(true);
    expect(ops("contacts", "update")).toHaveLength(0);
  });

  test("phone/email/display_name null no tocan contacts", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    const r = await updateMember("m1", { phone: null, email: null, display_name: null });
    expect(r.ok).toBe(true);
    expect(ops("contacts", "update")).toHaveLength(0);
  });

  test("phone nuevo actualiza contacts del contact_id vinculado", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    const r = await updateMember("m1", { phone: "1166" });
    expect(r.ok).toBe(true);
    const u = ops("contacts", "update")[0];
    expect(u.payload).toEqual({ phone: "1166" });
    expect(u.filters).toContainEqual(["eq", "id", "c1"]);
  });

  test("DNI duplicado -> dni_duplicado", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    results["members.update"] = { error: dup };
    expect(await updateMember("m1", { dni: "1.222.333" })).toEqual({
      ok: false,
      error: "dni_duplicado",
    });
  });
});

describe("setMemberStatus", () => {
  test("actualiza status, no borra", async () => {
    await setMemberStatus("m1", "inactivo");
    expect(ops("members", "update")[0].payload).toEqual({ status: "inactivo" });
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });
});

describe("Médico: solo sus pacientes", () => {
  const medico = (doctor_id: string | null) => {
    roleState.profile = { role: "medico", doctor_id, active: true };
  };
  beforeEach(() => {
    calls.length = 0;
    for (const k of Object.keys(results)) delete results[k];
  });
  afterEach(() => {
    roleState.profile = { role: "presidente", doctor_id: null, active: true };
  });

  test("listMembers filtra por contactos con turno o expediente suyo", async () => {
    medico("d1");
    results["appointments.select"] = { data: [{ contact_id: "c1" }] };
    results["reprocann_cases.select"] = { data: [{ contact_id: "c2" }] };
    results["members.select"] = { data: [] };
    await listMembers();
    const q = calls.find((c) => c.table === "members");
    expect(q?.filters).toContainEqual(["in", "contact_id", ["c1", "c2"]]);
  });
  test("sin ficha o sin pacientes -> lista vacía y no consulta socios", async () => {
    medico(null);
    expect(await listMembers()).toEqual([]);
    medico("d1");
    results["appointments.select"] = { data: [] };
    results["reprocann_cases.select"] = { data: [] };
    expect(await listMembers()).toEqual([]);
    expect(calls.some((c) => c.table === "members")).toBe(false);
  });
  test("getMember de un socio que no es su paciente -> null", async () => {
    medico("d1");
    results["appointments.select"] = { data: [{ contact_id: "c1" }] };
    results["reprocann_cases.select"] = { data: [] };
    results["members.select"] = { data: { id: "m9", contact_id: "c9", source_lead_id: null } };
    expect(await getMember("m9")).toBeNull();
    results["members.select"] = { data: { id: "m1", contact_id: "c1", source_lead_id: null } };
    expect((await getMember("m1"))?.id).toBe("m1");
  });
  test("tesorería lee todos los socios pero no crea", async () => {
    roleState.profile = { role: "tesoreria", doctor_id: null, active: true };
    results["members.select"] = { data: [] };
    await listMembers();
    const q = calls.find((c) => c.table === "members");
    expect(q?.filters.some((f) => f[0] === "in")).toBe(false);
  });
});
