import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({ requirePermission: async () => ({ id: "u1", tenantId: "00000000-0000-4000-8000-0000000000aa" }) }));

const session = vi.hoisted(() => ({ inserts: [] as unknown[] }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({ from: () => ({ insert: async (p: unknown) => { session.inserts.push(p); return { error: null }; } }) }) }));

const quota = vi.hoisted(() => ({ block: false }));
vi.mock("@/lib/usage/quotas", async (orig) => {
  const actual = await orig<typeof import("@/lib/usage/quotas")>();
  return { ...actual, assertQuota: async () => { if (quota.block) throw new actual.QuotaError("members"); } };
});

const convert = vi.hoisted(() => ({ convertLeadToMember: vi.fn(), finalizeConversion: vi.fn() }));
vi.mock("@/app/admin/socios/convert-actions", () => convert);

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
const calls = vi.hoisted(() => [] as Call[]);
const results = vi.hoisted(() => ({} as Record<string, { data?: unknown; error?: { message: string } | null }>));
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: () => ({
    from: (table: string) => {
      const call: Call = { table, op: "select", filters: [] };
      calls.push(call);
      const settle = () => {
        const r = results[`${table}.${call.op}`] ?? {};
        return { data: r.data ?? null, error: r.error ?? null };
      };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update"]) {
        b[m] = (payload?: unknown) => {
          if (m !== "select") { call.op = m; call.payload = payload; }
          return b;
        };
      }
      for (const m of ["eq", "in", "limit", "order"]) b[m] = (...a: unknown[]) => { call.filters.push([m, ...a]); return b; };
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(settle()).then(res, rej);
      return b;
    },
  }),
}));

import { armarLegajo, confirmarLegajo, marcarLegajoEnviado, registrarCanonPagado } from "./legajo-actions";

const CARD = "11111111-1111-4111-8111-111111111111";
const ACC = "22222222-2222-4222-8222-222222222222";
const pago = { account_id: ACC, amount: "40000", paid_on: "2026-12-14" };
const ops = (table: string, op: string) => calls.filter((c) => c.table === table && c.op === op);
const card = (over: Record<string, unknown> = {}) => ({ data: { id: CARD, lead_id: "L1", member_id: "M1", legajo_sent_at: null, legajo_confirmed_at: null, ...over } });

beforeEach(() => {
  calls.length = 0;
  session.inserts.length = 0;
  quota.block = false;
  for (const k of Object.keys(results)) delete results[k];
  convert.convertLeadToMember.mockReset();
  convert.finalizeConversion.mockReset().mockResolvedValue({ ok: true });
});

describe("armarLegajo", () => {
  test("sin socio todavía: lo crea como en_legajo", async () => {
    results["member_onboarding.select"] = card({ member_id: null });
    convert.convertLeadToMember.mockResolvedValue({ ok: true, memberId: "M1" });
    const r = await armarLegajo(CARD, { first_name: "A", last_name: "B", dni: "1" } as never);
    expect(r).toEqual({ ok: true, memberId: "M1" });
    expect(convert.convertLeadToMember).toHaveBeenCalledWith("L1", expect.anything(), "legajo");
  });
  test("con socio ya creado: lo reabre sin crear otro", async () => {
    results["member_onboarding.select"] = card();
    const r = await armarLegajo(CARD, { first_name: "A", last_name: "B", dni: "1" } as never);
    expect(r).toEqual({ ok: true, memberId: "M1", alreadyConverted: true });
    expect(convert.convertLeadToMember).not.toHaveBeenCalled();
  });
  test("tarjeta inexistente", async () => {
    results["member_onboarding.select"] = { data: null };
    expect(await armarLegajo(CARD, {} as never)).toEqual({ ok: false, error: "tarjeta_inexistente" });
  });
});

describe("envío y confirmación", () => {
  test("marcarLegajoEnviado guarda la fecha", async () => {
    expect(await marcarLegajoEnviado(CARD)).toEqual({ ok: true });
    expect(Object.keys(ops("member_onboarding", "update")[0].payload as object)).toEqual(["legajo_sent_at"]);
  });
  test("confirmarLegajo guarda la fecha", async () => {
    expect(await confirmarLegajo(CARD)).toEqual({ ok: true });
    expect(Object.keys(ops("member_onboarding", "update")[0].payload as object)).toEqual(["legajo_confirmed_at"]);
  });
});

describe("registrarCanonPagado", () => {
  test("sin legajo confirmado también procede (decisión de la ONG, sin verificaciones)", async () => {
    results["member_onboarding.select"] = card();
    results["members.select"] = { data: { id: "M1", status: "en_legajo" } };
    expect(await registrarCanonPagado(CARD, { account_id: "", amount: "", paid_on: "", registrar: false })).toEqual({ ok: true });
    expect(convert.finalizeConversion).toHaveBeenCalledWith("L1", "M1");
  });
  test("sin socio (nunca se armó el legajo)", async () => {
    results["member_onboarding.select"] = card({ member_id: null });
    expect(await registrarCanonPagado(CARD, pago)).toEqual({ ok: false, error: "sin_legajo" });
  });
  test("confirmado: ingreso en Caja y luego alta del socio", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    results["finance_categories.select"] = { data: { id: "33333333-3333-4333-8333-333333333333" } };
    expect(await registrarCanonPagado(CARD, pago)).toEqual({ ok: true });
    const mov = ops("finance_movements", "insert")[0].payload as Record<string, unknown>;
    expect(mov).toMatchObject({ kind: "ingreso", amount: 40000, account_id: ACC, member_id: "M1", source_type: "canon", source_id: "M1" });
    expect(convert.finalizeConversion).toHaveBeenCalledWith("L1", "M1");
  });
  test("sin registrar el pago: da de alta sin ingreso en Caja (el canon se cobra después)", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    expect(await registrarCanonPagado(CARD, { account_id: "", amount: "", paid_on: "", registrar: false })).toEqual({ ok: true });
    expect(ops("finance_movements", "insert")).toHaveLength(0);
    expect(convert.finalizeConversion).toHaveBeenCalledWith("L1", "M1");
  });
  test("con aval explícito procede sin confirmación", async () => {
    results["member_onboarding.select"] = card();
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    results["finance_categories.select"] = { data: { id: "33333333-3333-4333-8333-333333333333" } };
    expect(await registrarCanonPagado(CARD, { ...pago, sinConfirmar: true })).toEqual({ ok: true });
  });
  test("si la categoría «Alta de socio» no existe, se crea por la sesión (tenant_service no inserta categorías)", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    results["finance_categories.select"] = { data: null };
    await registrarCanonPagado(CARD, pago);
    expect(session.inserts).toEqual([{ name: "Alta de socio", kind: "ingreso", system: true }]);
    expect(ops("finance_categories", "insert")).toHaveLength(0);
  });
  test("sin cupo de socios: no registra el ingreso (así un reintento no lo duplica)", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    quota.block = true;
    expect(await registrarCanonPagado(CARD, pago)).toEqual({ ok: false, error: "cupo_socios" });
    expect(ops("finance_movements", "insert")).toHaveLength(0);
    expect(convert.finalizeConversion).not.toHaveBeenCalled();
  });
  test("si el canon ya está en Caja (reintento tras un fallo): no duplica el ingreso y completa el alta", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    results["finance_categories.select"] = { data: { id: "33333333-3333-4333-8333-333333333333" } };
    results["finance_movements.select"] = { data: { id: "MOV1" } };
    expect(await registrarCanonPagado(CARD, pago)).toEqual({ ok: true });
    expect(ops("finance_movements", "insert")).toHaveLength(0);
    expect(convert.finalizeConversion).toHaveBeenCalledWith("L1", "M1");
  });
  test("si falla el ingreso en Caja, el socio no se activa", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo", first_name: "Ana", last_name: "Paz" } };
    results["finance_categories.select"] = { data: { id: "33333333-3333-4333-8333-333333333333" } };
    results["finance_movements.insert"] = { error: { message: "boom" } };
    const r = await registrarCanonPagado(CARD, pago);
    expect(r.ok).toBe(false);
    expect(convert.finalizeConversion).not.toHaveBeenCalled();
  });
  test("ya activo: no duplica el movimiento", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "activo" } };
    expect(await registrarCanonPagado(CARD, pago)).toEqual({ ok: true });
    expect(ops("finance_movements", "insert")).toHaveLength(0);
  });
  test("monto inválido", async () => {
    results["member_onboarding.select"] = card({ legajo_confirmed_at: "2026-12-14T10:00:00Z" });
    results["members.select"] = { data: { id: "M1", status: "en_legajo" } };
    expect((await registrarCanonPagado(CARD, { ...pago, amount: "0" })).ok).toBe(false);
  });
});
