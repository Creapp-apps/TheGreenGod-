import { beforeEach, describe, expect, test, vi } from "vitest";

type Call = [string, unknown[]];
const h = vi.hoisted(() => ({
  calls: [] as [string, unknown[]][],
  results: {} as Record<string, unknown>,
  adminCalls: [] as [string, unknown[]][],
  adminResult: { data: [{ id: "c1" }], error: null } as { data: unknown; error: unknown },
  revalidate: [] as string[],
  role: "admin" as "admin" | "agente",
  tenantIds: [] as string[],
}));

// Builder encadenable falso: registra cada llamada y resuelve con h.results[`tabla.modo`].
function builder(table: string, sink: Call[], resolve: (mode: string) => unknown) {
  const b: Record<string, unknown> = {};
  let mode = "select";
  for (const m of ["select", "eq", "is", "or", "update", "insert", "delete"]) {
    b[m] = (...args: unknown[]) => {
      sink.push([`${table}.${m}`, args]);
      if (m === "update" || m === "insert" || m === "delete") mode = m;
      return b;
    };
  }
  b.maybeSingle = async () => resolve(mode);
  b.then = (res: (v: unknown) => unknown) => Promise.resolve(resolve(mode)).then(res);
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => h.revalidate.push(p) }));
vi.mock("@/lib/auth/roles", () => ({
  // Jerárquico como el real: admin cumple "agente"; sin permiso redirige (tira).
  requirePermission: vi.fn(async (needed: string) => {
    if (needed === "eliminar" && h.role !== "admin") throw new Error("REDIRECT:/acceso-denegado");
    return { id: "staff1", role: h.role, full_name: null, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
const A = "11111111-1111-4111-8111-111111111111";
vi.mock("@/lib/tenant/db", () => ({
  getTenantDb: (id: string) => {
    h.tenantIds.push(id);
    return {
      tenantId: id,
      from: (t: string) =>
        builder(t, h.calls, (mode) => (mode === "delete" ? h.adminResult : (h.results[`${t}.${mode}`] ?? { data: [], error: null }))),
    };
  },
}));

import { requirePermission } from "@/lib/auth/roles";
import { closeConversation, deleteConversation } from "./conversation-actions";

/** Conversación tomada por una persona (lectura con la guardia) y su update. */
function setConv(leadId: string | null) {
  h.results["conversations.select"] = { data: { id: "c1", lead_id: leadId }, error: null };
  h.results["conversations.update"] = { data: [{ id: "c1" }], error: null };
}

const C1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const callsOf = (sink: Call[], name: string) => sink.filter(([n]) => n === name).map(([, a]) => a);

beforeEach(() => {
  h.calls.length = 0;
  h.tenantIds.length = 0;
  h.revalidate.length = 0;
  h.results = {};
  h.adminResult = { data: [{ id: "c1" }], error: null };
  h.role = "admin";
  vi.mocked(requirePermission).mockClear();
});

describe("closeConversation", () => {
  test("exige rol de staff", async () => {
    setConv(null);
    await closeConversation(C1);
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
  });

  test("devuelve la conversación al bot con sesión nueva y sin asignar", async () => {
    setConv(null);
    const res = await closeConversation(C1);
    expect(res).toEqual({ ok: true });
    const [patch] = callsOf(h.calls, "conversations.update")[0] as [Record<string, unknown>];
    expect(patch).toMatchObject({
      handled_by: "bot",
      bot_active: true,
      assigned_to: null,
      bot_waiting_since: null,
      bot_nudged_at: null,
    });
    const session = JSON.parse(patch.bot_state as string);
    expect(session.state).toBe("fin");
    expect(typeof session.touchedAt).toBe("string");
    expect(callsOf(h.calls, "conversations.eq")).toContainEqual(["id", C1]);
    expect(h.revalidate).toContain("/admin/leads");
  });

  test("solo aplica a chats tomados por una persona (guardia server-side en lectura y update)", async () => {
    setConv(null);
    await closeConversation(C1);
    expect(callsOf(h.calls, "conversations.or")).toEqual([
      ["handled_by.eq.human,bot_active.eq.false"],
      ["handled_by.eq.human,bot_active.eq.false"],
    ]);
  });

  test("un chat que atiende el bot se rechaza y no cambia nada", async () => {
    // El filtro handled_by=human|bot_active=false no matchea: la lectura no trae fila.
    h.results["conversations.select"] = { data: null, error: null };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
    expect(callsOf(h.calls, "leads.update")).toHaveLength(0);
    expect(callsOf(h.calls, "lead_events.insert")).toHaveLength(0);
    expect(h.revalidate).toHaveLength(0);
  });

  test("un agente puede cerrar", async () => {
    h.role = "agente";
    setConv(null);
    expect(await closeConversation(C1)).toEqual({ ok: true });
  });

  test("lead en handoff pasa a en_seguimiento (solo si sigue en handoff)", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
    expect(await closeConversation(C1)).toEqual({ ok: true });
    expect(callsOf(h.calls, "leads.update")).toEqual([[{ status: "en_seguimiento" }]]);
    const eqs = callsOf(h.calls, "leads.eq");
    expect(eqs).toContainEqual(["id", "l1"]);
    expect(eqs).toContainEqual(["status", "handoff"]);
    // Auditoría del cambio de estado.
    expect(callsOf(h.calls, "lead_events.insert")[0]?.[0]).toMatchObject({
      lead_id: "l1",
      actor_id: "staff1",
      kind: "status",
      data: { from: "handoff", to: "en_seguimiento" },
    });
  });

  test("lead en otro estado no se toca (sin auditoría)", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: [], error: null }; // el filtro status=handoff no matcheó
    expect(await closeConversation(C1)).toEqual({ ok: true });
    expect(callsOf(h.calls, "lead_events.insert")).toHaveLength(0);
  });

  test("sin lead no consulta leads", async () => {
    setConv(null);
    await closeConversation(C1);
    expect(callsOf(h.calls, "leads.update")).toHaveLength(0);
  });

  test("si el update no afecta filas (RLS o cambió en el medio) devuelve error", async () => {
    setConv(null);
    h.results["conversations.update"] = { data: [], error: null };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(h.revalidate).toHaveLength(0);
  });

  test("si el update falla devuelve error", async () => {
    setConv(null);
    h.results["conversations.update"] = { data: null, error: { message: "db" } };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
  });

  test("si falla el lead no se toca la conversación (nada a medias)", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: null, error: { message: "db" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    spy.mockRestore();
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
    expect(callsOf(h.calls, "lead_events.insert")).toHaveLength(0);
    expect(h.revalidate).toHaveLength(0);
  });

  test("el lead se actualiza antes que la conversación", async () => {
    setConv("l1");
    h.results["leads.update"] = { data: [{ id: "l1" }], error: null };
    await closeConversation(C1);
    const order = h.calls.map(([n]) => n).filter((n) => n === "leads.update" || n === "conversations.update");
    expect(order).toEqual(["leads.update", "conversations.update"]);
  });

  test("si la lectura falla devuelve error sin cambios", async () => {
    h.results["conversations.select"] = { data: null, error: { message: "db" } };
    expect(await closeConversation(C1)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(callsOf(h.calls, "conversations.update")).toHaveLength(0);
  });
});

describe("deleteConversation", () => {
  test("exige rol admin y borra la conversación por service_role", async () => {
    const res = await deleteConversation(C1);
    expect(requirePermission).toHaveBeenCalledWith("eliminar");
    expect(res).toEqual({ ok: true });
    expect(callsOf(h.calls, "conversations.delete")).toHaveLength(1);
    expect(callsOf(h.calls, "conversations.eq")).toContainEqual(["id", C1]);
  });

  test("un agente (no admin) es rechazado y no se borra nada", async () => {
    h.role = "agente";
    await expect(deleteConversation(C1)).rejects.toThrow("REDIRECT:/acceso-denegado");
    expect(h.calls).toHaveLength(0);
  });

  test("no borra leads, contactos ni socios", async () => {
    await deleteConversation(C1);
    const tables = new Set(h.calls.map(([n]) => n.split(".")[0]));
    expect([...tables]).toEqual(["conversations"]);
  });

  test("sin revalidatePath: el cliente refresca tras la animación de salida", async () => {
    await deleteConversation(C1);
    expect(h.revalidate).toHaveLength(0);
  });

  test("si no borró filas devuelve error", async () => {
    h.adminResult = { data: [], error: null };
    expect(await deleteConversation(C1)).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
  });

  test("si falla el borrado devuelve error", async () => {
    h.adminResult = { data: null, error: { message: "db" } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await deleteConversation(C1)).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    spy.mockRestore();
  });

  test("id vacío o que no es uuid no llama a la base", async () => {
    expect(await deleteConversation("")).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    expect(await deleteConversation("../x")).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    expect(await closeConversation("x")).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(h.calls).toHaveLength(0);
  });

  test("todo va por getTenantDb de la ONG de la sesión (nunca otra)", async () => {
    await deleteConversation(C1);
    setConv(null);
    await closeConversation(C1);
    expect(h.tenantIds.length).toBeGreaterThan(0);
    expect(h.tenantIds.every((id) => id === A)).toBe(true);
  });
});
