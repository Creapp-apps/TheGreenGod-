import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const results = vi.hoisted(() => ({} as Record<string, { data?: unknown; error?: { code?: string; message: string } | null }>));

vi.mock("server-only", () => ({}));
// Cupos: por defecto hay lugar; los tests de cupo lo hacen lanzar QuotaError.
const quota = vi.hoisted(() => ({ block: false }));
vi.mock("@/lib/usage/quotas", async (orig) => {
  const actual = await orig<typeof import("@/lib/usage/quotas")>();
  return {
    ...actual,
    assertQuota: async (_t: string, kind: "staff" | "members" | "storage") => {
      if (quota.block) throw new actual.QuotaError(kind);
    },
  };
});
const roleState = vi.hoisted(() => ({ profile: { role: "presidente", doctor_id: null as string | null, active: true }, fake: null as unknown, dbIds: [] as string[], deny: false }));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const M1 = "88888888-8888-4888-8888-888888888881";
const M9 = "88888888-8888-4888-8888-888888888889";
const prof = () => ({ ...roleState.profile, id: "u1", full_name: null, tenantId: "11111111-1111-4111-8111-111111111111" });
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: async () => {
    if (roleState.deny) throw new Error("NEXT_REDIRECT");
    return prof();
  },
  requireAnyPermission: async () => prof(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    roleState.dbIds.push(id);
    return roleState.fake ?? legacyDb();
  },
}));
const legacyDb = () => ({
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
});

import { createMember, updateMember, setMemberStatus, listMembers, getMember, deleteMember } from "./actions";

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
  quota.block = false;
  calls.length = 0;
  for (const k of Object.keys(results)) delete results[k];
});

describe("createMember", () => {
  test("reusa contacto existente sin socio", async () => {
    results["contacts.select"] = { data: [{ id: "c1" }] };
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: M1 } };
    const r = await createMember({ ...base, email: "a@b.com" });
    expect(r).toEqual({ ok: true, memberId: M1 });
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

describe("createMember: cupo de socios", () => {
  test("alta de socio rechazada con cupo_socios no inserta members", async () => {
    results["contacts.select"] = { data: [] };
    results["contacts.insert"] = { data: { id: "c9" } };
    quota.block = true;
    expect(await createMember({ ...base, email: "x@y.com" })).toEqual({ ok: false, error: "cupo_socios" });
    expect(ops("members", "insert")).toHaveLength(0);
  });

  test("reactivar un socio sin lugar no cambia el estado", async () => {
    results["members.select"] = { data: { status: "inactivo" } };
    quota.block = true;
    expect(await setMemberStatus(M1, "activo")).toBe("cupo_socios");
    expect(ops("members", "update")).toHaveLength(0);
  });

  test("reactivar un socio ya activo o desactivar no chequea el cupo y actualiza", async () => {
    quota.block = true;
    results["members.select"] = { data: { status: "activo" } };
    expect(await setMemberStatus(M1, "activo")).toBeNull();
    expect(await setMemberStatus(M1, "inactivo")).toBeNull();
    expect(ops("members", "update")).toHaveLength(2);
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
    const r = await updateMember(M1, { phone: "", email: "  ", display_name: "" });
    expect(r.ok).toBe(true);
    expect(ops("contacts", "update")).toHaveLength(0);
  });

  test("phone/email/display_name null no tocan contacts", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    const r = await updateMember(M1, { phone: null, email: null, display_name: null });
    expect(r.ok).toBe(true);
    expect(ops("contacts", "update")).toHaveLength(0);
  });

  test("phone nuevo actualiza contacts del contact_id vinculado", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    const r = await updateMember(M1, { phone: "1166" });
    expect(r.ok).toBe(true);
    const u = ops("contacts", "update")[0];
    expect(u.payload).toEqual({ phone: "1166" });
    expect(u.filters).toContainEqual(["eq", "id", "c1"]);
  });

  test("DNI duplicado -> dni_duplicado", async () => {
    results["members.select"] = { data: { contact_id: "c1" } };
    results["members.update"] = { error: dup };
    expect(await updateMember(M1, { dni: "1.222.333" })).toEqual({
      ok: false,
      error: "dni_duplicado",
    });
  });
});

describe("setMemberStatus", () => {
  test("una persona en legajo no se activa ni se desactiva a mano: el alta es con «Canon pagado»", async () => {
    results["members.select"] = { data: { status: "en_legajo" } };
    await setMemberStatus(M1, "activo");
    await setMemberStatus(M1, "inactivo");
    expect(ops("members", "update")).toHaveLength(0);
  });
  test("actualiza status, no borra", async () => {
    await setMemberStatus(M1, "inactivo");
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
    const q = calls.filter((c) => c.table === "members").at(-1);
    expect(q?.filters).toContainEqual(["in", "contact_id", ["c1", "c2"]]);
  });
  test("sin ficha o sin pacientes -> lista vacía y no consulta socios", async () => {
    medico(null);
    expect(await listMembers()).toEqual([]);
    medico("d1");
    results["appointments.select"] = { data: [] };
    results["reprocann_cases.select"] = { data: [] };
    expect(await listMembers()).toEqual([]);
    // Se consulta quién es «médico tratante» de alguien, pero no se lista ningún socio.
    expect(calls.some((c) => c.table === "members" && c.filters.some((f) => f[0] === "in"))).toBe(false);
  });
  test("getMember de un socio que no es su paciente -> null", async () => {
    medico("d1");
    results["appointments.select"] = { data: [{ contact_id: "c1" }] };
    results["reprocann_cases.select"] = { data: [] };
    results["members.select"] = { data: { id: M9, contact_id: "c9", source_lead_id: null } };
    expect(await getMember(M9)).toBeNull();
    results["members.select"] = { data: { id: M1, contact_id: "c1", source_lead_id: null } };
    expect((await getMember(M1))?.id).toBe(M1);
  });
  test("tesorería lee todos los socios pero no crea", async () => {
    roleState.profile = { role: "tesoreria", doctor_id: null, active: true };
    results["members.select"] = { data: [] };
    await listMembers();
    const q = calls.find((c) => c.table === "members");
    expect(q?.filters.some((f) => f[0] === "in" && f[1] === "contact_id")).toBe(false);
    // «en_legajo» todavía no es socia: el listado la excluye
    expect(q?.filters).toContainEqual(["in", "status", ["activo", "inactivo", "en_alta"]]);
  });
});

describe("createMember / updateMember: solo columnas de MemberInput", () => {
  test("createMember descarta tenant_id, status y source_lead_id del cuerpo", async () => {
    results["contacts.select"] = { data: [{ id: "c1" }] };
    results["members.select"] = { data: null };
    results["members.insert"] = { data: { id: M1 } };
    await createMember({ ...base, email: "a@b.com", tenant_id: B, status: "inactivo", source_lead_id: M9 } as never);
    const ins = ops("members", "insert")[0].payload as Record<string, unknown>;
    expect(ins).not.toHaveProperty("tenant_id");
    expect(ins).not.toHaveProperty("status");
    expect(ins).not.toHaveProperty("source_lead_id");
  });
  test("updateMember descarta tenant_id, status y contact_id", async () => {
    results["members.select"] = { data: { id: M1, contact_id: "c1" } };
    await updateMember(M1, { notes: "n", tenant_id: B, status: "inactivo", contact_id: M9 } as never);
    expect(ops("members", "update")[0].payload).toEqual({ notes: "n" });
  });
});

describe("aislamiento por ONG (getTenantDb real en modo filter sobre un fetch simulado)", () => {
  let requests: RecordedRequest[];
  let exists: boolean;
  const NF = { ok: false, error: "no_encontrado" };
  beforeEach(() => {
    exists = true;
    roleState.dbIds = [];
    roleState.deny = false;
    roleState.profile = { role: "presidente", doctor_id: null, active: true };
    const f = fakeRestTenantDb(
      A,
      (table, method) => {
        if (!exists) return [];
        if (table === "members") return method === "GET" ? [{ id: M1, contact_id: "c1", first_name: "A", last_name: "B", dni: "1" }] : [{ id: M1 }];
        if (table === "contacts") return method === "GET" ? [] : [{ id: "c9" }];
        return [];
      },
      0,
    );
    roleState.fake = f.db;
    requests = f.requests;
  });
  afterAll(() => {
    roleState.fake = null;
  });

  test("todas las actions quedan acotadas a A y solo piden getTenantDb(A)", async () => {
    await createMember({ ...base, email: "a@b.com", tenant_id: B } as never);
    await updateMember(M1, { notes: "n", phone: "1166", tenant_id: B } as never);
    await setMemberStatus(M1, "inactivo");
    await listMembers({ q: "a" });
    await getMember(M1);
    await deleteMember(M1);
    assertAllScoped(requests, A);
    expect(new Set(roleState.dbIds)).toEqual(new Set([A]));
    for (const r of requests.filter((x) => x.method === "POST" || x.method === "PATCH")) expect(JSON.stringify(r.body)).not.toContain(B);
  });

  test("socio de B: borrar/editar -> no_encontrado, sin escrituras y sin contar movimientos", async () => {
    exists = false;
    expect(await deleteMember(M1)).toEqual(NF);
    expect(await updateMember(M1, { notes: "x", phone: "1" })).toEqual(NF);
    await setMemberStatus(M1, "inactivo");
    expect(await getMember(M1)).toBeNull();
    // solo SELECT del socio (acotado a A) y el PATCH inocuo de setMemberStatus; ni conteos ni DELETE
    expect(requests.filter((r) => r.method === "DELETE" || r.method === "POST")).toEqual([]);
    expect(requests.filter((r) => r.method === "HEAD")).toEqual([]);
    assertAllScoped(requests, A);
  });

  test("con historial no borra; los conteos son de A", async () => {
    const f = fakeRestTenantDb(A, (t) => (t === "members" ? [{ id: M1 }] : []), 3);
    roleState.fake = f.db;
    expect(await deleteMember(M1)).toEqual({ ok: false, error: "con_historial" });
    expect(f.requests.some((r) => r.method === "DELETE")).toBe(false);
    assertAllScoped(f.requests, A);
  });

  test("ids que no son uuid -> no_encontrado sin consultar", async () => {
    expect(await deleteMember("../x")).toEqual(NF);
    expect(await updateMember(`${B}/x`, { notes: "x" })).toEqual(NF);
    expect(await getMember("x")).toBeNull();
    await setMemberStatus("x", "inactivo");
    expect(requests).toEqual([]);
  });

  test("sin permiso: se corta antes de pedir datos", async () => {
    roleState.deny = true;
    await expect(deleteMember(M1)).rejects.toThrow("NEXT_REDIRECT");
    expect(roleState.dbIds).toEqual([]);
  });
});
