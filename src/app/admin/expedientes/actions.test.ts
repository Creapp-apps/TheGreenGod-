import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const rpcCalls = vi.hoisted(() => [] as { fn: string; args: Record<string, unknown> }[]);
const results = vi.hoisted(
  () => ({} as Record<string, { data?: unknown; error?: { code?: string; message: string } | null }>),
);

const TENANT = "00000000-0000-4000-8000-0000000000aa";
const roleState = vi.hoisted(() => ({ profile: { id: "u1", tenantId: "00000000-0000-4000-8000-0000000000aa", role: "presidente", doctor_id: null as string | null, active: true } }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: "u1", tenantId: "00000000-0000-4000-8000-0000000000aa" })),
  requireAnyPermission: vi.fn(async () => roleState.profile),
}));
// tablas por getTenantDb (0043) y RPC por el cliente de sesión: el mismo cliente falso registra las dos cosas
const tenantIds = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: (id: string) => {
    tenantIds.push(id);
    return fake.client();
  },
}));
vi.mock("@/lib/expedientes/terms-notice", () => ({ sendTermsNotice: vi.fn(async () => ({ email: false, whatsapp: false })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/time/zone", () => ({ getClubTz: async () => "America/Argentina/Buenos_Aires" }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => fake.client() }));
const fake = vi.hoisted(() => ({
  client: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      const r = results[`rpc.${fn}`] ?? results["rpc"] ?? {};
      return { data: r.data ?? null, error: r.error ?? null };
    },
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
          if (m !== "select") {
            call.op = m;
            call.payload = payload;
          }
          return b;
        };
      }
      for (const m of ["eq", "or", "lte", "limit", "order", "in"]) {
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

import { advanceCaseStatus, createCase, getCase, listCases, updateCaseDetails } from "./actions";

const ops = (table: string, op: string) => calls.filter((c) => c.table === table && c.op === op);

beforeEach(() => {
  calls.length = 0;
  rpcCalls.length = 0;
  tenantIds.length = 0;
  for (const k of Object.keys(results)) delete results[k];
});

describe("createCase", () => {
  test("23505 en el único parcial -> expediente_activo", async () => {
    results["rpc.create_case"] = {
      error: { code: "23505", message: 'violates "reprocann_cases_one_active"' },
    };
    const r = await createCase({ contact: { contactId: "c1" } });
    expect(r).toEqual({ ok: false, error: "expediente_activo" });
  });

  test("ok -> rpc create_case atómico con caso + evento inicial", async () => {
    results["rpc.create_case"] = { data: "k1" };
    const r = await createCase({ contact: { contactId: "c1" }, memberId: "m1" });
    expect(r).toEqual({ ok: true, caseId: "k1" });
    expect(rpcCalls[0].fn).toBe("create_case");
    expect(rpcCalls[0].args.p_case).toMatchObject({ contact_id: "c1", member_id: "m1", created_by: "u1" });
    expect(rpcCalls[0].args.p_event).toHaveProperty("message");
    expect(ops("reprocann_cases", "insert")).toHaveLength(0);
    expect(ops("case_events", "insert")).toHaveLength(0);
    // el contacto se resolvió/leyó por getTenantDb con la ONG de la sesión
    expect(tenantIds.every((t) => t === TENANT)).toBe(true);
  });
});

describe("advanceCaseStatus", () => {
  test("en_evaluacion + avanzar -> rpc aprobado con expiry y 3 eventos", async () => {
    results["reprocann_cases.select"] = { data: { status: "en_evaluacion", approved_at: "2026-01-10" } };
    const r = await advanceCaseStatus("k1", "avanzar");
    expect(r).toEqual({ ok: true });
    expect(rpcCalls).toHaveLength(1);
    const a = rpcCalls[0].args as Record<string, unknown>;
    expect(rpcCalls[0].fn).toBe("advance_case");
    expect(a.p_new_status).toBe("aprobado");
    expect(a.p_approved_at).toBe("2026-01-10");
    expect(a.p_expires_at).toBe("2029-01-10");
    expect(a.p_omit_pending).toBe(false);
    expect(a.p_from_status).toBe("en_evaluacion");
    const evs = a.p_events as { type: string; scheduled_for?: string }[];
    expect(evs.filter((e) => e.type === "cambio_estado")).toHaveLength(1);
    const rem = evs.filter((e) => e.type === "recordatorio_renovacion");
    expect(rem.map((e) => e.scheduled_for)).toEqual(["2028-11-11", "2028-12-11"]);
  });

  test("aprobado + rechazar -> transicion_invalida, sin rpc", async () => {
    results["reprocann_cases.select"] = { data: { status: "aprobado", approved_at: "2026-01-10" } };
    expect(await advanceCaseStatus("k1", "rechazar")).toEqual({ ok: false, error: "transicion_invalida" });
    expect(rpcCalls).toHaveLength(0);
  });

  test("aprobado + vencer -> rpc con p_omit_pending true", async () => {
    results["reprocann_cases.select"] = { data: { status: "aprobado", approved_at: "2026-01-10" } };
    expect((await advanceCaseStatus("k1", "vencer")).ok).toBe(true);
    expect(rpcCalls[0].args.p_omit_pending).toBe(true);
    expect(rpcCalls[0].args.p_new_status).toBe("vencido");
  });

  test("error de rpc -> error", async () => {
    results["reprocann_cases.select"] = { data: { status: "nuevo", approved_at: null } };
    results["rpc"] = { error: { message: "boom" } };
    expect(await advanceCaseStatus("k1", "avanzar")).toEqual({ ok: false, error: "error" });
  });
});

describe("updateCaseDetails", () => {
  test("credential_url insegura -> url_invalida, sin update", async () => {
    const r = await updateCaseDetails("k1", { credential_url: "javascript:alert(1)" });
    expect(r).toEqual({ ok: false, error: "url_invalida" });
    expect(ops("reprocann_cases", "update")).toHaveLength(0);
  });

  test("cambiar expires_at en aprobado -> rpc requeue_reminders con 2 nuevos", async () => {
    results["reprocann_cases.select"] = { data: { status: "aprobado", approved_at: "2026-01-10", expires_at: "2029-01-10" } };
    const r = await updateCaseDetails("k1", { expires_at: "2030-06-30" });
    expect(r).toEqual({ ok: true });
    expect(ops("reprocann_cases", "update")[0].payload).toMatchObject({ expires_at: "2030-06-30" });
    expect(ops("case_events", "update")).toHaveLength(0);
    expect(rpcCalls[0].fn).toBe("requeue_reminders");
    expect(rpcCalls[0].args.p_case_id).toBe("k1");
    const ev = rpcCalls[0].args.p_events as { scheduled_for: string }[];
    expect(ev.map((e) => e.scheduled_for)).toEqual(["2030-05-01", "2030-05-31"]);
  });

  test("requeue falla -> recordatorios_error", async () => {
    results["reprocann_cases.select"] = { data: { status: "aprobado", approved_at: "2026-01-10", expires_at: "2029-01-10" } };
    results["rpc.requeue_reminders"] = { error: { message: "x" } };
    expect(await updateCaseDetails("k1", { expires_at: "2030-06-30" })).toEqual({ ok: false, error: "recordatorios_error" });
  });

  test("aprobado con solo notes -> no re-encola", async () => {
    results["reprocann_cases.select"] = { data: { status: "aprobado", approved_at: "2026-01-10", expires_at: "2029-01-10" } };
    await updateCaseDetails("k1", { notes: "x" });
    expect(rpcCalls).toHaveLength(0);
  });

  test("aprobado con fechas iguales -> no re-encola", async () => {
    results["reprocann_cases.select"] = { data: { status: "aprobado", approved_at: "2026-01-10", expires_at: "2029-01-10" } };
    await updateCaseDetails("k1", { approved_at: "2026-01-10", expires_at: "2029-01-10" });
    expect(rpcCalls).toHaveLength(0);
  });

  test("error de select -> error, no no_encontrado", async () => {
    results["reprocann_cases.select"] = { error: { message: "db" } };
    expect(await updateCaseDetails("k1", { notes: "x" })).toEqual({ ok: false, error: "error" });
    expect(await advanceCaseStatus("k1", "avanzar")).toEqual({ ok: false, error: "error" });
  });

  test("caso no aprobado -> no toca eventos", async () => {
    results["reprocann_cases.select"] = { data: { status: "nuevo", approved_at: null, expires_at: null } };
    await updateCaseDetails("k1", { notes: "x" });
    expect(rpcCalls).toHaveLength(0);
  });
});

describe("Médico: solo sus expedientes", () => {
  const medico = (doctor_id: string | null) => {
    roleState.profile = { ...roleState.profile, role: "medico", doctor_id };
  };
  afterEach(() => {
    roleState.profile = { ...roleState.profile, role: "presidente", doctor_id: null };
  });

  test("listCases filtra por su ficha", async () => {
    medico("d1");
    results["reprocann_cases.select"] = { data: [] };
    await listCases();
    expect(calls[0].filters).toContainEqual(["eq", "doctor_id", "d1"]);
  });
  test("sin ficha vinculada: lista vacía y no consulta", async () => {
    medico(null);
    expect(await listCases()).toEqual([]);
    expect(calls).toHaveLength(0);
  });
  test("getCase de otro médico -> null", async () => {
    medico("d1");
    results["reprocann_cases.select"] = { data: { id: "k1", doctor_id: "d2" } };
    expect(await getCase("k1")).toBeNull();
  });
  test("no avanza el expediente de otro médico", async () => {
    medico("d1");
    results["reprocann_cases.select"] = { data: { status: "en_evaluacion", approved_at: null, doctor_id: "d2" } };
    // fuera de su alcance = no existe para él (mismo código que un id de otra ONG)
    expect(await advanceCaseStatus("k1", "avanzar")).toEqual({ ok: false, error: "no_encontrado" });
    expect(rpcCalls).toHaveLength(0);
  });
  test("no edita el expediente de otro médico", async () => {
    medico("d1");
    results["reprocann_cases.select"] = { data: { doctor_id: "d2" } };
    expect(await updateCaseDetails("k1", { notes: "x" })).toEqual({ ok: false, error: "no_encontrado" });
    expect(ops("reprocann_cases", "update")).toHaveLength(0);
  });
  test("edita el suyo y el update también filtra por su ficha (si cambió de médico en el medio, no escribe)", async () => {
    medico("d1");
    results["reprocann_cases.select"] = { data: { status: "nuevo", approved_at: null, expires_at: null, doctor_id: "d1" } };
    expect(await updateCaseDetails("k1", { notes: "x" })).toEqual({ ok: true });
    expect(ops("reprocann_cases", "update")[0].filters).toContainEqual(["eq", "doctor_id", "d1"]);
  });
  test("sí avanza el suyo", async () => {
    medico("d1");
    results["reprocann_cases.select"] = { data: { status: "en_evaluacion", approved_at: "2026-01-10", doctor_id: "d1" } };
    expect((await advanceCaseStatus("k1", "avanzar")).ok).toBe(true);
  });
});
