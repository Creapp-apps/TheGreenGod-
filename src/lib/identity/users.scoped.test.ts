import { describe, expect, test, vi } from "vitest";

// getTenantDb real (plan B) sobre un fetch que graba: cada request de profiles tiene que salir acotado a la ONG.
// El cliente de plataforma es un simulador mínimo (GoTrue y tenant_users no se miden acá).

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const h = vi.hoisted(() => ({ requests: [] as { method: string; url: string; body: unknown }[], tenantIds: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/mail/mailer", () => ({ getMailer: () => ({ send: async () => ({ ok: true }) }) }));
vi.mock("@/lib/platform/db", () => {
  const empty = { data: null, error: null };
  const chain = (): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "is", "gt", "insert", "update", "delete", "upsert"]) b[m] = () => b;
    b.maybeSingle = async () => empty;
    b.single = async () => ({ data: { id: "pr-1" }, error: null });
    b.then = (res: (v: unknown) => unknown) => Promise.resolve(empty).then(res);
    return b;
  };
  return {
    createPlatformClient: () => ({
      from: () => chain(),
      auth: { admin: { createUser: async () => ({ data: { user: { id: "u-1" } }, error: null }), deleteUser: async () => ({ error: null }) } },
    }),
  };
});
vi.mock("@/lib/tenant/db", async () => {
  const actual = await vi.importActual<object>("@/lib/tenant/db");
  const { instrumentedTenantDb } = await import("@/lib/tenant/testing/instrumented");
  return {
    ...actual,
    getTenantDb: (tenantId: string) => {
      h.tenantIds.push(tenantId);
      const { db, requests } = instrumentedTenantDb(tenantId);
      h.requests = requests;
      return db;
    },
  };
});

import { assertAllScoped } from "@/lib/tenant/testing/instrumented";
import { createTenantUser } from "./users";

describe("users.ts: profiles por getTenantDb(A)", () => {
  test("todo request a profiles sale acotado a la ONG (assertAllScoped)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await createTenantUser(A, { loginEmail: "ana@club.com", fullName: "Ana", role: "medico", invite: false, password: "una-clave-larga-1" });
    expect(h.tenantIds).toEqual([A]);
    expect(h.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual(["PATCH /rest/v1/profiles"]);
    assertAllScoped(h.requests, A);
  });
});
