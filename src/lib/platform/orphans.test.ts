import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const NOW = Date.parse("2030-01-01T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MEMBER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ORPHAN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const FRESH = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let fullPages = false;
let authUsers: Array<{ id: string; created_at: string }> = [];
const tables: Record<string, Array<{ auth_user_id: string }>> = {};
const raiseAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./alerts", () => ({ raiseAlert: (...a: unknown[]) => raiseAlert(...a) }));
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    auth: { admin: { listUsers: async ({ page, perPage }: { page: number; perPage: number }) => ({ data: { users: fullPages ? Array.from({ length: perPage }, (_, i) => ({ id: `u-${page}-${i}`, created_at: ago(5000) })) : page === 1 ? authUsers : [] }, error: null }) } },
    from: (t: string) => ({ select: () => ({ in: async (_c: string, ids: string[]) => ({ data: (tables[t] ?? []).filter((r) => ids.includes(r.auth_user_id)), error: null }) }) }),
  }),
}));

import { findAuthOrphans, reportAuthOrphans } from "./orphans";

beforeEach(() => {
  raiseAlert.mockClear();
  fullPages = false;
  authUsers = [
    { id: ADMIN, created_at: ago(5000) },
    { id: MEMBER, created_at: ago(5000) },
    { id: ORPHAN, created_at: ago(120) },
    { id: FRESH, created_at: ago(10) },
  ];
  tables.tenant_users = [{ auth_user_id: MEMBER }, { auth_user_id: ADMIN }];
  tables.platform_admins = [{ auth_user_id: ADMIN }];
});

describe("findAuthOrphans", () => {
  test("lista el huérfano y no al admin de plataforma, a un miembro ni a un usuario de menos de una hora", async () => {
    const r = await findAuthOrphans({ now: NOW });
    expect(r).toEqual([{ authUserId: ORPHAN, createdAt: ago(120) }]);
  });
  test("un admin de plataforma sin fila en tenant_users tampoco es huérfano", async () => {
    tables.tenant_users = [{ auth_user_id: MEMBER }];
    const r = await findAuthOrphans({ now: NOW });
    expect(r.map((o) => o.authUserId)).toEqual([ORPHAN]);
  });
});

describe("reportAuthOrphans", () => {
  test("con huérfanos levanta auth_orphans con el conteo y sin ids; sin huérfanos no levanta nada", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      expect(await reportAuthOrphans()).toBe(1);
      expect(raiseAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "auth_orphans", meta: { count: 1, partial: false } }));
      expect(JSON.stringify(raiseAlert.mock.calls)).not.toContain(ORPHAN);
      raiseAlert.mockClear();
      authUsers = authUsers.filter((u) => u.id !== ORPHAN);
      expect(await reportAuthOrphans()).toBe(0);
      expect(raiseAlert).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  test("si hay más usuarios de Auth que las páginas que se revisan, levanta auth_orphans_truncated (no un conteo parcial en silencio)", async () => {
    fullPages = true;
    tables.tenant_users = [];
    tables.platform_admins = [];
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      await reportAuthOrphans();
    } finally {
      vi.useRealTimers();
    }
    expect(raiseAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "auth_orphans_truncated" }));
    expect(raiseAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "auth_orphans", meta: expect.objectContaining({ partial: true }) }));
  });
});
