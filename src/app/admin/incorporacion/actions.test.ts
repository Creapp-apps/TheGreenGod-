import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

type Call = { table: string; op: string; payload?: unknown; filters: unknown[][] };
type Res = { data?: unknown; error?: { code?: string; message: string } | null };
const calls = vi.hoisted(() => [] as Call[]);
const results = vi.hoisted(() => ({} as Record<string, Res>));
const perms = vi.hoisted(() => ({ asked: [] as string[], deny: new Set<string>() }));

vi.mock("@/lib/auth/roles", () => ({
  requirePermission: async (p: string) => {
    perms.asked.push(p);
    if (perms.deny.has(p)) throw new Error("NEXT_REDIRECT");
    return { id: "u1", tenantId: "00000000-0000-4000-8000-0000000000aa" };
  },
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

import { assignCard, countOverdueCards, getBoardPlan, getLeadOnboardingStep, listAssignees, listBoard, moveCard, sendToOnboarding, updateNotes } from "./actions";

const ops = (table: string, op: string) => calls.filter((c) => c.table === table && c.op === op);
const planOk = { value: { alta_monto: 40000, expensa_monto: 60000, vencimientos_dias: { contactada: 3 } } };
const UUID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  calls.length = 0;
  perms.asked.length = 0;
  perms.deny.clear();
  for (const k of Object.keys(results)) delete results[k];
});

describe("moveCard", () => {
  test("entre columnas actualiza el paso y deja el vencimiento vacío", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    results["member_onboarding.update"] = { data: [{ id: "O1" }] };
    expect(await moveCard("O1", "en_revision_medica")).toEqual({ ok: true });
    const upd = ops("member_onboarding", "update")[0];
    expect(upd.payload).toMatchObject({ step: "en_revision_medica", due_at: null });
    // solo mueve si sigue en el paso que se leyó (dos pestañas a la vez)
    expect(upd.filters).toContainEqual(["eq", "step", "en_proceso"]);
  });

  test("se puede volver atrás y saltar una columna", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "reprocann_tramite" } };
    results["member_onboarding.update"] = { data: [{ id: "O1" }] };
    expect(await moveCard("O1", "en_proceso")).toEqual({ ok: true });
  });

  test("hacia «activa» devuelve needs=convertir y no escribe", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "reprocann_tramite" } };
    expect(await moveCard("O1", "activa")).toEqual({ ok: true, needs: "convertir" });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });

  test("desde una tarjeta cerrada rechaza con paso_cerrado", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "descartada" } };
    expect(await moveCard("O1", "en_proceso")).toEqual({ ok: false, error: "paso_cerrado" });
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });

  test("guarda la nota al descartar", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    results["member_onboarding.update"] = { data: [{ id: "O1" }] };
    await moveCard("O1", "descartada", "  no responde  ");
    expect(ops("member_onboarding", "update")[0].payload).toMatchObject({ step: "descartada", notes: "no responde" });
  });

  test("si otra pestaña ya la movió devuelve cambio_concurrente", async () => {
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_proceso" } };
    results["member_onboarding.update"] = { data: [] };
    expect(await moveCard("O1", "en_revision_medica")).toEqual({ ok: false, error: "cambio_concurrente" });
  });

  test("tarjeta inexistente", async () => {
    results["member_onboarding.select"] = { data: null };
    expect(await moveCard("O1", "en_revision_medica")).toEqual({ ok: false, error: "no_encontrada" });
  });

  test("pide el permiso socios.editar", async () => {
    perms.deny.add("socios.editar");
    await expect(moveCard("O1", "en_revision_medica")).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toHaveLength(0);
  });
});

describe("sendToOnboarding (Enviar a incorporaciones)", () => {
  test("crea la tarjeta en «En proceso»", async () => {
    results["leads.select"] = { data: { id: UUID, converted_member_id: null } };
    results["member_onboarding.select"] = { data: null };
    expect(await sendToOnboarding(UUID)).toEqual({ ok: true, step: "en_proceso" });
    expect(ops("member_onboarding", "insert")[0].payload).toMatchObject({ lead_id: UUID, step: "en_proceso" });
    expect(perms.asked).toEqual(["socios.editar"]);
  });

  test("si ya está en el tablero no inserta ni mueve: dice en qué columna está", async () => {
    results["leads.select"] = { data: { id: UUID, converted_member_id: null } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "en_revision_medica" } };
    expect(await sendToOnboarding(UUID)).toEqual({ ok: true, step: "en_revision_medica", already: true });
    expect(ops("member_onboarding", "insert")).toHaveLength(0);
    expect(ops("member_onboarding", "update")).toHaveLength(0);
  });

  test("una tarjeta descartada vuelve a «En proceso»", async () => {
    results["leads.select"] = { data: { id: UUID, converted_member_id: null } };
    results["member_onboarding.select"] = { data: { id: "O1", step: "descartada" } };
    expect(await sendToOnboarding(UUID)).toEqual({ ok: true, step: "en_proceso" });
    expect(ops("member_onboarding", "update")[0].payload).toMatchObject({ step: "en_proceso" });
  });

  test("quien ya es socio, o un lead inexistente, no entra", async () => {
    results["leads.select"] = { data: { id: UUID, converted_member_id: "M1" } };
    expect(await sendToOnboarding(UUID)).toEqual({ ok: false, error: "ya_es_socio" });
    results["leads.select"] = { data: null };
    expect(await sendToOnboarding(UUID)).toEqual({ ok: false, error: "lead_inexistente" });
    expect(await sendToOnboarding("no-uuid")).toEqual({ ok: false, error: "lead_inexistente" });
    expect(ops("member_onboarding", "insert")).toHaveLength(0);
  });

  test("getLeadOnboardingStep devuelve la columna o null (cerradas cuentan como no enviada)", async () => {
    results["member_onboarding.select"] = { data: { step: "reprocann_tramite" } };
    expect(await getLeadOnboardingStep(UUID)).toBe("reprocann_tramite");
    results["member_onboarding.select"] = { data: { step: "activa" } };
    expect(await getLeadOnboardingStep(UUID)).toBeNull();
    results["member_onboarding.select"] = { data: null };
    expect(await getLeadOnboardingStep(UUID)).toBeNull();
  });
});

describe("listBoard / assignCard", () => {
  test("marca vencidas las tarjetas con due_at pasado y arma el nombre desde el contacto", async () => {
    results["member_onboarding.select"] = {
      data: [
        { id: "O1", step: "en_proceso", lead_id: "L1", member_id: null, due_at: "2020-01-01T00:00:00Z", step_changed_at: "2020-01-01T00:00:00Z", assigned_to: null, notes: null, lead: { contacts: { display_name: "Micaela K.", phone: "+5491100000009" } } },
        { id: "O2", step: "en_revision_medica", lead_id: "L2", member_id: null, due_at: "2999-01-01T00:00:00Z", step_changed_at: "2026-12-01T00:00:00Z", assigned_to: "U1", notes: null, lead: { contacts: null } },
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
        { id: "A", step: "en_proceso", lead_id: "L1", member_id: null, due_at: null, step_changed_at: "2026-12-01T00:00:00Z", assigned_to: null, notes: null, lead: null },
        { id: "B", step: "activa", lead_id: "L2", member_id: "M2", due_at: null, step_changed_at: "2026-11-01T00:00:00Z", assigned_to: null, notes: null, lead: null },
      ],
    };
    const cards = await listBoard();
    const sel = ops("member_onboarding", "select");
    expect(sel).toHaveLength(2);
    const open = sel.find((c) => c.filters.some((f) => f[0] === "in" && (f[2] as string[]).includes("en_proceso")))!;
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

});

describe("listAssignees", () => {
  test("lista a quienes operan el tablero (presidente y administración) pidiendo socios.editar", async () => {
    results["profiles.select"] = { data: [{ id: UUID, full_name: "Ana" }] };
    expect(await listAssignees()).toEqual([{ id: UUID, full_name: "Ana" }]);
    expect(perms.asked).toEqual(["socios.editar"]);
    expect(ops("profiles", "select")[0].filters).toContainEqual(["in", "role", ["presidente", "administracion", "medico"]]);
  });
});

describe("countOverdueCards", () => {
  test("cuenta solo las tarjetas del tablero con vencimiento pasado, pidiendo socios.editar", async () => {
    results["member_onboarding.select"] = {
      data: [
        { step: "en_proceso", due_at: "2020-01-01T00:00:00Z" },
        { step: "en_revision_medica", due_at: "2999-01-01T00:00:00Z" },
        { step: "reprocann_tramite", due_at: null },
        { step: "en_proceso", due_at: "2021-01-01T00:00:00Z" },
      ],
    };
    expect(await countOverdueCards()).toBe(2);
    expect(perms.asked).toEqual(["socios.editar"]);
    expect(ops("member_onboarding", "select")[0].filters).toContainEqual(["in", "step", ["en_proceso", "en_revision_medica", "reprocann_tramite"]]);
  });
});
