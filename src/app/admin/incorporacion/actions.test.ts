import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
type Res = { data?: unknown; error?: { code?: string; message: string } | null };
const calls = vi.hoisted(() => [] as Call[]);
const results = vi.hoisted(() => ({} as Record<string, Res>));
const perms = vi.hoisted(() => ({ asked: [] as string[], deny: new Set<string>() }));
const rpc = vi.hoisted(() => ({ calls: [] as { fn: string; args: unknown }[], error: null as null | { code?: string; message: string } }));

vi.mock("@/lib/auth/roles", () => ({
  requirePermission: async (p: string) => {
    perms.asked.push(p);
    if (perms.deny.has(p)) throw new Error("NEXT_REDIRECT");
    return { id: "u1", tenantId: "00000000-0000-4000-8000-0000000000aa" };
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      rpc.calls.push({ fn, args });
      return { data: "MOV1", error: rpc.error };
    },
  }),
}));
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
      for (const m of ["select", "insert", "update", "upsert", "delete"]) {
        b[m] = (payload?: unknown) => {
          if (m !== "select") {
            call.op = m;
            call.payload = payload;
          }
          return b;
        };
      }
      for (const m of ["eq", "in", "is", "neq", "order", "limit"]) {
        b[m] = (...args: unknown[]) => {
          call.filters.push([m, ...args]);
          return b;
        };
      }
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(settle()).then(res, rej);
      return b;
    },
  }),
}));

import { assignCard, countOverdueCards, getBoardPlan, listAssignees, listBoard, listFinanceAccounts, moveCard, registerAltaPayment, startOnboardingForMember, updateNotes } from "./actions";

const ops = (table: string, op: string) => calls.filter((c) => c.table === table && c.op === op);
const planOk = { value: { alta_monto: 40000, expensa_monto: 60000, vencimientos_dias: { contactada: 3 } } };
const UUID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  calls.length = 0;
  rpc.calls.length = 0;
  rpc.error = null;
  perms.asked.length = 0;
  perms.deny.clear();
  for (const k of Object.keys(results)) delete results[k];
});

describe("moveCard", () => {
  test("hacia condiciones_aceptadas devuelve needs=convertir y no escribe", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "contactada" } };
    results["business_settings.select"] = { data: planOk };
    expect(await moveCard("O1", "condiciones_aceptadas")).toEqual({ ok: true, needs: "convertir" });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });

  test("con el plan sin configurar rechaza con plan_sin_configurar", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "contactada" } };
    results["business_settings.select"] = { data: null };
    expect(await moveCard("O1", "condiciones_aceptadas")).toEqual({ ok: false, error: "plan_sin_configurar" });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });

  test("de alta_pagada a contactada rechaza con retroceso_con_pago", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "alta_pagada" } };
    results["business_settings.select"] = { data: planOk };
    expect(await moveCard("O1", "contactada")).toEqual({ ok: false, error: "retroceso_con_pago" });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });

  test("por_contactar a contactada actualiza el paso y el vencimiento según el plan (3 días)", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "por_contactar" } };
    results["business_settings.select"] = { data: planOk };
    results["member_onboarding.update"] = { data: [{ id: "O1" }] };
    const before = Date.now();
    expect(await moveCard("O1", "contactada")).toEqual({ ok: true });
    const upd = ops("member_onboarding", "update")[0];
    const p = upd.payload as { step: string; due_at: string; step_changed_at: string };
    expect(p.step).toBe("contactada");
    const days = (new Date(p.due_at).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(2.99);
    expect(days).toBeLessThan(3.01);
    // solo mueve si sigue en el paso que se leyó (dos pestañas a la vez)
    expect(upd.filters).toContainEqual(["eq", "step", "por_contactar"]);
  });

  test("si otra pestaña ya la movió devuelve cambio_concurrente", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "por_contactar" } };
    results["business_settings.select"] = { data: planOk };
    results["member_onboarding.update"] = { data: [] };
    expect(await moveCard("O1", "contactada")).toEqual({ ok: false, error: "cambio_concurrente" });
  });

  test("tarjeta inexistente", async () => {
    results["member_onboarding.select"] = { data: null };
    expect(await moveCard("O1", "contactada")).toEqual({ ok: false, error: "no_encontrada" });
  });

  test("pide el permiso socios.editar", async () => {
    perms.deny.add("socios.editar");
    await expect(moveCard("O1", "contactada")).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toHaveLength(0);
  });
});

describe("registerAltaPayment", () => {
  const input = { accountId: UUID, amount: 40000, paidOn: "2026-12-07" };

  test("sin permiso finanzas no llama al RPC", async () => {
    perms.deny.add("finanzas");
    await expect(registerAltaPayment("O1", input)).rejects.toThrow("NEXT_REDIRECT");
    expect(rpc.calls).toHaveLength(0);
  });

  test("llama a finance_register_member_alta con el socio de la tarjeta", async () => {
    results["member_onboarding.select"] = { data: { member_id: "M1", step: "condiciones_aceptadas" } };
    expect(await registerAltaPayment("O1", input)).toEqual({ ok: true });
    expect(rpc.calls).toEqual([
      { fn: "finance_register_member_alta", args: { p_member_id: "M1", p_account: UUID, p_amount: 40000, p_paid_on: "2026-12-07", p_note: "" } },
    ]);
  });

  test("si la tarjeta no está en condiciones_aceptadas no llama al RPC", async () => {
    results["member_onboarding.select"] = { data: { member_id: "M1", step: "contactada" } };
    expect((await registerAltaPayment("O1", input)).ok).toBe(false);
    expect(rpc.calls).toHaveLength(0);
  });

  test("monto inválido no llama al RPC", async () => {
    results["member_onboarding.select"] = { data: { member_id: "M1", step: "condiciones_aceptadas" } };
    expect((await registerAltaPayment("O1", { ...input, amount: 0 })).ok).toBe(false);
    expect(rpc.calls).toHaveLength(0);
  });

  test("error del RPC se devuelve en castellano", async () => {
    results["member_onboarding.select"] = { data: { member_id: "M1", step: "condiciones_aceptadas" } };
    rpc.error = { message: "forbidden", code: "42501" };
    const r = await registerAltaPayment("O1", input);
    expect(r).toEqual({ ok: false, error: "No tenés permiso para esta acción." });
  });
});

describe("startOnboardingForMember", () => {
  test("crea la tarjeta en contactada para un socio sin pagos que vino de un lead", async () => {
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1" } };
    results["member_onboarding.select"] = { data: null };
    results["member_payments.select"] = { data: [] };
    expect(await startOnboardingForMember("M1")).toEqual({ ok: true });
    expect(ops("member_onboarding", "insert")[0].payload).toMatchObject({ lead_id: "L1", member_id: "M1", step: "contactada" });
  });

  test("si ya tiene tarjeta no inserta otra", async () => {
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1" } };
    results["member_onboarding.select"] = { data: { id: "O1" } };
    expect(await startOnboardingForMember("M1")).toEqual({ ok: true });
    expect(ops("member_onboarding", "insert")).toHaveLength(0);
  });

  test("un socio con pagos no entra a incorporación", async () => {
    results["members.select"] = { data: { id: "M1", source_lead_id: "L1" } };
    results["member_onboarding.select"] = { data: null };
    results["member_payments.select"] = { data: [{ id: "P1" }] };
    expect(await startOnboardingForMember("M1")).toEqual({ ok: false, error: "ya_tiene_pagos" });
    expect(ops("member_onboarding", "insert")).toHaveLength(0);
  });

  test("un socio que no vino de un lead no se puede incorporar", async () => {
    results["members.select"] = { data: { id: "M1", source_lead_id: null } };
    results["member_onboarding.select"] = { data: null };
    results["member_payments.select"] = { data: [] };
    expect(await startOnboardingForMember("M1")).toEqual({ ok: false, error: "sin_lead" });
  });
});

describe("listBoard / assignCard", () => {
  test("marca vencidas las tarjetas con due_at pasado y arma el nombre desde el contacto", async () => {
    results["member_onboarding.select"] = {
      data: [
        { id: "O1", step: "contactada", lead_id: "L1", member_id: null, due_at: "2020-01-01T00:00:00Z", step_changed_at: "2020-01-01T00:00:00Z", assigned_to: null, alta_amount: null, notes: null, lead: { contacts: { display_name: "Micaela K.", phone: "+5491100000009" } } },
        { id: "O2", step: "por_contactar", lead_id: "L2", member_id: null, due_at: "2999-01-01T00:00:00Z", step_changed_at: "2026-12-01T00:00:00Z", assigned_to: "U1", alta_amount: null, notes: null, lead: { contacts: null } },
      ],
    };
    const cards = await listBoard();
    expect(cards.map((c) => [c.id, c.overdue, c.name])).toEqual([
      ["O1", true, "Micaela K."],
      ["O2", false, "Sin nombre"],
    ]);
    expect(cards[0].phone).toBe("+5491100000009");
  });

  test("las abiertas se piden sin tope práctico (500) y las cerradas aparte, las más recientes, con su propio límite", async () => {
    results["member_onboarding.select"] = {
      data: [
        { id: "A", step: "contactada", lead_id: "L1", member_id: null, due_at: null, step_changed_at: "2026-12-01T00:00:00Z", assigned_to: null, alta_amount: null, notes: null, lead: null },
        { id: "B", step: "activa", lead_id: "L2", member_id: "M2", due_at: null, step_changed_at: "2026-11-01T00:00:00Z", assigned_to: null, alta_amount: null, notes: null, lead: null },
      ],
    };
    const cards = await listBoard();
    const sel = ops("member_onboarding", "select");
    expect(sel).toHaveLength(2);
    const open = sel.find((c) => c.filters.some((f) => f[0] === "in" && (f[2] as string[]).includes("por_contactar")))!;
    const closed = sel.find((c) => c.filters.some((f) => f[0] === "in" && (f[2] as string[]).includes("activa")))!;
    expect(open.filters).toContainEqual(["limit", 500]);
    expect(closed.filters).toContainEqual(["order", "step_changed_at", { ascending: false }]);
    expect(closed.filters).toContainEqual(["limit", 50]);
    // cada consulta aporta solo lo suyo: no se duplica aunque la base devuelva todo
    expect(cards.map((c) => c.id).sort()).toEqual(["A", "B"]);
  });

  test("assignCard rechaza a quien no es de la ONG", async () => {
    results["profiles.select"] = { data: null };
    expect(await assignCard("O1", UUID)).toEqual({ ok: false });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });
});

describe("acciones auxiliares de la ficha", () => {
  test("updateNotes guarda el texto recortado y rechaza más de 2000 caracteres", async () => {
    results["member_onboarding.update"] = { data: [{ id: "O1" }] };
    expect(await updateNotes("O1", "  llamar el jueves  ")).toEqual({ ok: true });
    expect(ops("member_onboarding", "update")[0].payload).toEqual({ notes: "llamar el jueves" });
    expect(await updateNotes("O1", "a".repeat(2001))).toEqual({ ok: false });
    expect(ops("member_onboarding", "update")).toHaveLength(1);
  });

  test("getBoardPlan pide socios.editar (no ajustes) y devuelve el plan parseado", async () => {
    results["business_settings.select"] = { data: planOk };
    const plan = await getBoardPlan();
    expect(perms.asked).toEqual(["socios.editar"]);
    expect(plan.alta_monto).toBe(40000);
  });

  test("listFinanceAccounts pide finanzas", async () => {
    results["finance_accounts.select"] = { data: [{ id: UUID, name: "Efectivo" }] };
    expect(await listFinanceAccounts()).toEqual([{ id: UUID, name: "Efectivo" }]);
    expect(perms.asked).toEqual(["finanzas"]);
  });
});

describe("listAssignees", () => {
  test("lista a quienes operan el tablero (presidente y administración) pidiendo socios.editar", async () => {
    results["profiles.select"] = { data: [{ id: UUID, full_name: "Ana" }] };
    expect(await listAssignees()).toEqual([{ id: UUID, full_name: "Ana" }]);
    expect(perms.asked).toEqual(["socios.editar"]);
    expect(ops("profiles", "select")[0].filters).toContainEqual(["in", "role", ["presidente", "administracion"]]);
  });
});

describe("countOverdueCards", () => {
  test("cuenta solo las tarjetas del tablero con vencimiento pasado, pidiendo socios.editar", async () => {
    results["member_onboarding.select"] = {
      data: [
        { step: "contactada", due_at: "2020-01-01T00:00:00Z" },
        { step: "por_contactar", due_at: "2999-01-01T00:00:00Z" },
        { step: "alta_pagada", due_at: null },
        { step: "contactada", due_at: "2021-01-01T00:00:00Z" },
      ],
    };
    expect(await countOverdueCards()).toBe(2);
    expect(perms.asked).toEqual(["socios.editar"]);
    expect(ops("member_onboarding", "select")[0].filters).toContainEqual(["in", "step", ["por_contactar", "contactada", "condiciones_aceptadas", "alta_pagada"]]);
  });
});
