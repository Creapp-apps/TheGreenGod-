import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const sendText = vi.hoisted(() => vi.fn());
const recordOutbound = vi.hoisted(() => vi.fn());
const sendReaction = vi.hoisted(() => vi.fn());
const updates = vi.hoisted(() => [] as Record<string, unknown>[]);
const state = vi.hoisted(() => ({
  conv: null as Record<string, unknown> | null,
  updateError: null as { message: string } | null,
}));

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const CB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const scoped = vi.hoisted(() => ({ fake: null as unknown, ids: [] as string[] }));
const requirePermission = vi.hoisted(() => vi.fn(async () => ({ tenantId: "11111111-1111-4111-8111-111111111111" })));
vi.mock("@/lib/auth/roles", () => ({ requirePermission }));
vi.mock("@/lib/meta/send-for-tenant", () => ({ sendTextForTenant: sendText, sendReactionForTenant: sendReaction }));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    scoped.ids.push(id);
    return scoped.fake ?? memDb();
  },
}));
const memDb = () => ({
  from: () => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: state.conv }) }),
    }),
    update: (patch: Record<string, unknown>) => {
      updates.push(patch);
      return { eq: async () => ({ error: state.updateError }) };
    },
  }),
});

import { assertAllScoped } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import { assignConversation, sendReply, getConversationMessages, markConversationRead, reactToMessage } from "./actions";

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

describe("sendReply", () => {
  beforeEach(() => {
    sendText.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.x" });
    recordOutbound.mockReset().mockResolvedValue(undefined);
    updates.length = 0;
    state.updateError = null;
  });

  test("sendReply bloquea WhatsApp fuera de 24h", async () => {
    state.conv = {
      id: "c1",
      channel: "whatsapp",
      external_id: "549115",
      last_inbound_at: hoursAgo(25),
    };
    const res = await sendReply(C1, "hola");
    expect(res).toEqual({ ok: false, error: "ventana_24h" });
    expect(sendText).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  test("respuesta humana desactiva el bot", async () => {
    state.conv = {
      id: "c1",
      channel: "whatsapp",
      external_id: "549115",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply(C1, "hola");
    expect(res.ok).toBe(true);
    expect(sendText).toHaveBeenCalledWith(A, "whatsapp", "549115", "hola");
    expect(recordOutbound).toHaveBeenCalledTimes(1);
    expect(recordOutbound.mock.calls[0][0]).toBe(A); // la ONG de la sesión
    expect(updates).toContainEqual({ handled_by: "human", bot_active: false });
  });

  test("canales no-WhatsApp no tienen ventana de 24h", async () => {
    state.conv = {
      id: "c2",
      channel: "instagram",
      external_id: "igsid",
      last_inbound_at: hoursAgo(100),
    };
    const res = await sendReply(C1, "hola");
    expect(res.ok).toBe(true);
    expect(sendText).toHaveBeenCalledTimes(1);
  });

  test("si falla el update de standdown no envía", async () => {
    state.updateError = { message: "db" };
    state.conv = {
      id: "c3",
      channel: "instagram",
      external_id: "igsid",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply(C1, "hola");
    expect(res).toEqual({ ok: false, error: "No se pudo tomar la conversación." });
    expect(sendText).not.toHaveBeenCalled();
  });

  test("WhatsApp con last_inbound_at null o inválido se bloquea", async () => {
    for (const v of [null, "no-es-fecha"]) {
      state.conv = { id: "c4", channel: "whatsapp", external_id: "549", last_inbound_at: v };
      expect(await sendReply(C1, "hola")).toEqual({ ok: false, error: "ventana_24h" });
    }
    expect(sendText).not.toHaveBeenCalled();
  });

  test("si recordOutbound tira, igual devuelve ok", async () => {
    recordOutbound.mockRejectedValue(new Error("x"));
    state.conv = { id: "c5", channel: "instagram", external_id: "ig", last_inbound_at: hoursAgo(1) };
    expect((await sendReply(C1, "hola")).ok).toBe(true);
  });

  test("integration_missing y limit_reached devuelven mensajes es-AR", async () => {
    state.conv = { id: "c3", channel: "messenger", external_id: "psid", last_inbound_at: hoursAgo(1) };
    sendText.mockResolvedValue({ ok: false, error: "integration_missing" });
    expect(await sendReply(C1, "hola")).toEqual({
      ok: false,
      error: "Esta organización no tiene Meta conectado. Conectalo en Ajustes → Integraciones.",
    });
    sendText.mockResolvedValue({ ok: false, error: "limit_reached" });
    expect(await sendReply(C1, "hola")).toEqual({ ok: false, error: "Se alcanzó el tope mensual de mensajes de tu plan." });
  });

  test("si sendText falla el bot queda apagado (ya tomó el humano)", async () => {
    sendText.mockResolvedValue({ ok: false, error: "boom" });
    state.conv = {
      id: "c2",
      channel: "messenger",
      external_id: "psid",
      last_inbound_at: hoursAgo(1),
    };
    const res = await sendReply(C1, "hola");
    expect(res).toEqual({ ok: false, error: "boom" });
    expect(updates).toContainEqual({ handled_by: "human", bot_active: false });
  });
});

describe("permiso de bandeja", () => {
  test("sendReply, lectura y marcado exigen bandeja; sin permiso no envía ni consulta", async () => {
    requirePermission.mockRejectedValue(new Error("REDIRECT:/acceso-denegado"));
    sendText.mockClear();
    await expect(sendReply(C1, "hola")).rejects.toThrow("REDIRECT");
    await expect(getConversationMessages(C1)).rejects.toThrow("REDIRECT");
    await expect(markConversationRead(C1)).rejects.toThrow("REDIRECT");
    expect(requirePermission).toHaveBeenCalledWith("bandeja");
    expect(sendText).not.toHaveBeenCalled();
    requirePermission.mockResolvedValue({ tenantId: A });
  });
});

describe("aislamiento por ONG (getTenantDb real sobre fetch simulado)", () => {
  beforeEach(() => {
    sendText.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.x" });
    recordOutbound.mockReset().mockResolvedValue(undefined);
    scoped.ids = [];
    updates.length = 0;
  });
  afterEach(() => {
    scoped.fake = null;
  });

  test("responder a una conversación de B -> no_encontrado, nada a Meta y nada escrito", async () => {
    const f = fakeRestTenantDb(A, () => []); // el filtro por ONG no encuentra la conversación de B
    scoped.fake = f.db;
    expect(await sendReply(CB, "hola")).toEqual({ ok: false, error: "no_encontrado" });
    expect(sendText).not.toHaveBeenCalled();
    expect(recordOutbound).not.toHaveBeenCalled();
    expect(f.requests.filter((r) => r.method !== "GET")).toEqual([]);
    assertAllScoped(f.requests, A);
    expect(scoped.ids).toEqual([A]);
  });

  test("id que no es uuid: no_encontrado sin consultar", async () => {
    const f = fakeRestTenantDb(A, () => []);
    scoped.fake = f.db;
    expect(await sendReply("../x", "hola")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getConversationMessages("x")).toEqual([]);
    await markConversationRead("x");
    await assignConversation("x", "y");
    expect(f.requests).toEqual([]);
    expect(sendText).not.toHaveBeenCalled();
  });

  test("responder a una conversación de A: todo acotado a A y el mensaje se registra en A", async () => {
    const f = fakeRestTenantDb(A, (table, method) =>
      table === "conversations" && method === "GET" ? [{ id: C1, channel: "instagram", external_id: "ig", last_inbound_at: null }] : [],
    );
    scoped.fake = f.db;
    expect(await sendReply(C1, "hola")).toEqual({ ok: true });
    expect(sendText).toHaveBeenCalledWith(A, "instagram", "ig", "hola");
    expect(recordOutbound.mock.calls[0][0]).toBe(A);
    assertAllScoped(f.requests, A);
  });

  test("lecturas y marcado van por la ONG de la sesión", async () => {
    const f = fakeRestTenantDb(A, () => []);
    scoped.fake = f.db;
    await getConversationMessages(CB);
    await markConversationRead(CB);
    assertAllScoped(f.requests, A);
    expect(scoped.ids).toEqual([A, A]);
  });

  test("assignConversation: un usuario de otra ONG no existe para la ONG de la sesión -> no se asigna", async () => {
    const f = fakeRestTenantDb(A, () => []); // profiles de A: no está
    scoped.fake = f.db;
    await assignConversation(C1, "cccccccc-cccc-4ccc-8ccc-ccccccccccc1");
    expect(f.requests.filter((r) => r.method !== "GET")).toEqual([]);
    assertAllScoped(f.requests, A);
  });

  test("assignConversation: usuario de la bandeja de A -> se asigna con el filtro de A", async () => {
    const f = fakeRestTenantDb(A, (table, method) => (table === "profiles" && method === "GET" ? [{ role: "presidente" }] : []));
    scoped.fake = f.db;
    await assignConversation(C1, "cccccccc-cccc-4ccc-8ccc-ccccccccccc1");
    expect(f.requests.map((r) => r.method)).toEqual(["GET", "PATCH"]);
    assertAllScoped(f.requests, A);
    expect(JSON.stringify(f.requests)).not.toContain(B);
  });
});

describe("reactToMessage", () => {
  const M1 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
  const setup = (msg: Record<string, unknown> | null, conv: Record<string, unknown> | null) => {
    const f = fakeRestTenantDb(A, (table, method) => {
      if (method !== "GET") return [];
      if (table === "messages") return msg ? [msg] : [];
      if (table === "conversations") return conv ? [conv] : [];
      return [];
    });
    scoped.fake = f.db;
    return f;
  };
  const inMsg = { id: M1, conversation_id: C1, direction: "in", external_id: "wamid.IN" };
  const waConv = (h: number) => ({ id: C1, channel: "whatsapp", external_id: "549115", last_inbound_at: hoursAgo(h) });

  beforeEach(() => sendReaction.mockReset().mockResolvedValue({ ok: true, messageId: "r1" }));

  test("reacciona con el ID de Meta del mensaje y guarda la reacción", async () => {
    const f = setup(inMsg, waConv(1));
    expect(await reactToMessage(M1, "👍")).toEqual({ ok: true });
    expect(sendReaction).toHaveBeenCalledWith(A, "whatsapp", "549115", "wamid.IN", "👍");
    expect(f.requests.some((r) => r.method === "PATCH")).toBe(true);
    assertAllScoped(f.requests, A);
  });

  test("emoji null quita la reacción", async () => {
    setup(inMsg, waConv(1));
    expect(await reactToMessage(M1, null)).toEqual({ ok: true });
    expect(sendReaction).toHaveBeenCalledWith(A, "whatsapp", "549115", "wamid.IN", null);
  });

  test("WhatsApp fuera de 24 h: no se manda nada", async () => {
    setup(inMsg, waConv(25));
    expect(await reactToMessage(M1, "❤️")).toEqual({ ok: false, error: "ventana_24h" });
    expect(sendReaction).not.toHaveBeenCalled();
  });

  test("emoji no ofrecido, mensaje nuestro o inexistente: no_encontrado / rechazo sin enviar", async () => {
    setup(inMsg, waConv(1));
    expect((await reactToMessage(M1, "💩")).ok).toBe(false);
    setup({ ...inMsg, direction: "out" }, waConv(1));
    expect(await reactToMessage(M1, "👍")).toEqual({ ok: false, error: "no_encontrado" });
    setup(null, null);
    expect(await reactToMessage(M1, "👍")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await reactToMessage("no-uuid", "👍")).toEqual({ ok: false, error: "no_encontrado" });
    expect(sendReaction).not.toHaveBeenCalled();
  });

  test("si Meta rechaza, devuelve error y no guarda la reacción", async () => {
    sendReaction.mockResolvedValue({ ok: false, error: "x" });
    const f = setup(inMsg, { id: C1, channel: "instagram", external_id: "ig", last_inbound_at: null });
    const res = await reactToMessage(M1, "👍");
    expect(res.ok).toBe(false);
    expect(f.requests.some((r) => r.method === "PATCH")).toBe(false);
  });
});
