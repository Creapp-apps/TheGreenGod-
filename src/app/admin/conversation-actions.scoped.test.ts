import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";

const A = "11111111-1111-4111-8111-111111111111";
const CB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const state = vi.hoisted(() => ({ fake: null as unknown, ids: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: "staff1", role: "presidente", full_name: null, tenantId: "11111111-1111-4111-8111-111111111111" })),
}));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    state.ids.push(id);
    return state.fake;
  },
}));

import { closeConversation, deleteConversation, getDeleteChatInfo } from "./conversation-actions";

// Con getTenantDb real sobre fetch simulado: la conversación de B no existe para A (el filtro por ONG no la devuelve).
describe("conversaciones de otra ONG (getTenantDb real sobre fetch simulado)", () => {
  beforeEach(() => {
    state.ids = [];
    state.fake = null;
  });

  test("cerrar, eliminar e info de eliminación con un id de B: error genérico, sin escrituras y todo acotado a A", async () => {
    const f = fakeRestTenantDb(A, () => []);
    state.fake = f.db;
    expect(await closeConversation(CB)).toEqual({ ok: false, error: "No se pudo cerrar el chat." });
    expect(await deleteConversation(CB)).toEqual({ ok: false, error: "No se pudo eliminar el chat." });
    expect(await getDeleteChatInfo(CB)).toEqual({ ok: true, pendingSigningLink: false });
    // el DELETE sí sale, pero con el filtro de A: no afecta ninguna fila (devuelve [])
    expect(f.requests.filter((r) => r.method === "PATCH" || r.method === "POST")).toEqual([]);
    assertAllScoped(f.requests, A);
    expect(state.ids.every((id) => id === A)).toBe(true);
  });
});
