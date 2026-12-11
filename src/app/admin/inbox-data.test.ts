import { beforeEach, describe, expect, test, vi } from "vitest";

type Call = [string, unknown[]];
const h = vi.hoisted(() => ({
  calls: [] as Call[],
  results: {} as Record<string, { data?: unknown; count?: number; error?: unknown }>,
  userId: "u1" as string | null,
}));

function builder(table: string) {
  const b: Record<string, unknown> = {};
  const result = () => h.results[table] ?? { data: [], error: null, count: 0 };
  for (const m of ["select", "eq", "is", "or", "in", "order", "range", "limit", "ilike"]) {
    b[m] = (...args: unknown[]) => {
      h.calls.push([`${table}.${m}`, args]);
      return b;
    };
  }
  b.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res);
  return b;
}

vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async () => ({ id: h.userId, tenantId: "00000000-0000-4000-8000-0000000000aa" })) }));
// la bandeja lee por getTenantDb con la ONG de la sesión (0043)
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => ({ from: (t: string) => builder(t) }) }));

import { requirePermission } from "@/lib/auth/roles";
import { getInbox } from "./inbox-data";

const find = (name: string) => h.calls.filter((c) => c[0] === name);

const convRow = {
  id: "c1",
  channel: "whatsapp",
  external_id: "e1",
  contact_name: "Juana",
  contact_handle: null,
  last_message_at: "2026-01-02T10:00:00.000Z",
  last_message_preview: "hola",
  last_inbound_at: "2026-01-02T10:00:00.000Z",
  unread: 1,
  bot_active: true,
  handled_by: "bot",
  assigned_to: null,
  lead_id: null,
  lead: null,
};
const leadRow = {
  id: "lw1",
  status: "nuevo",
  classification: null,
  channel_source: "asociacion",
  created_at: "2026-01-03T10:00:00.000Z",
  converted_member_id: null,
  contacts: { display_name: "Pedro", phone: "11", email: "p@x.com" },
  assignee: null,
};

describe("getInbox", () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.userId = "u1";
    h.results = {
      conversations: { data: [convRow], error: null },
      leads: { data: [leadRow], count: 1, error: null },
      profiles: { data: [{ id: "u1", full_name: "Agente", role: "agente" }], error: null },
    };
  });

  test("requiere rol agente y devuelve ítems de ambos tipos, ordenados", async () => {
    const { items } = await getInbox({ page: 1 });
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
    expect(items.map((i) => i.kind).sort()).toEqual(["conversation", "lead"]);
    // lead (03) va antes que conversación (02)
    expect(items[0].id).toBe("lw1");
  });

  test("limita la fuente leads a web/asociacion", async () => {
    await getInbox({ page: 1 });
    const inCall = find("leads.in")[0];
    expect(inCall[1]).toEqual(["channel_source", ["web", "asociacion"]]);
  });

  test("la búsqueda aplica ilike sobre el contacto (histórico, server-side)", async () => {
    await getInbox({ page: 1, q: "pedro" });
    const orCall = find("leads.or")[0];
    expect(String(orCall[1][0])).toContain("display_name.ilike.*pedro*");
  });

  test("la búsqueda también mira dentro de los mensajes y devuelve las conversaciones", async () => {
    h.results.messages = { data: [{ conversation_id: "c1" }, { conversation_id: "c1" }, { conversation_id: "c2" }], error: null };
    const r = await getInbox({ page: 1, q: "equipo" });
    expect(find("messages.ilike")[0][1]).toEqual(["text", "%equipo%"]);
    expect(r.messageMatchIds).toEqual(["c1", "c2"]);
    h.calls.length = 0;
    expect((await getInbox({ page: 1, q: "ab" })).messageMatchIds).toEqual([]);
    expect(find("messages.ilike")).toHaveLength(0);
  });

  test("webPending cuenta los leads web en estado nuevo", async () => {
    const { webPending } = await getInbox({ page: 1 });
    expect(webPending).toBe(1);
  });

  test("devuelve webTotal (total de leads web que matchean el filtro)", async () => {
    h.results.leads = { data: [leadRow], count: 457, error: null };
    const { webTotal } = await getInbox({ page: 1 });
    expect(webTotal).toBe(457);
  });
});
