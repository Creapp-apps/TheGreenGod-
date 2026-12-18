import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({
  session: { id: "u1", email: null, tenantId: "t1", sessionId: "s1" } as null | { id: string; email: null; tenantId: string; sessionId: string | null },
  expired: false,
  check: vi.fn(),
  close: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/lib/auth/roles", () => ({ getVerifiedSession: async () => h.session }));
vi.mock("@/lib/mcp/session-guard", () => ({
  checkPanelActivity: (a: unknown) => (h.check(a), Promise.resolve({ expired: h.expired, sessionIdleMin: 30 })),
  closePanelSession: (a: unknown) => h.close(a),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({ auth: { signOut: h.signOut } }) }));

import { POST } from "./route";

const req = (headers: Record<string, string> = {}) => new Request("https://x.test/api/panel/actividad", { method: "POST", headers });
beforeEach(() => {
  h.session = { id: "u1", email: null, tenantId: "t1", sessionId: "s1" };
  h.expired = false;
  h.check.mockClear();
  h.close.mockClear();
  h.signOut.mockClear();
});

describe("POST /api/panel/actividad", () => {
  test("sin sesión → 401 expired", async () => {
    h.session = null;
    const r = await POST(req());
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ expired: true });
    expect(h.check).not.toHaveBeenCalled();
  });
  test("con sesión vigente → 200 y registra la actividad", async () => {
    const r = await POST(req());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, sessionIdleMin: 30 });
    expect(h.check).toHaveBeenCalledWith({ tenantId: "t1", userId: "u1", sessionId: "s1", touch: true, mobile: false });
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
  test("desde un celular el latido avisa que es móvil (el servidor no vence la sesión por inactividad)", async () => {
    await POST(new Request("http://x/api/panel/actividad", { method: "POST", headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148" } }));
    expect(h.check).toHaveBeenCalledWith(expect.objectContaining({ mobile: true }));
  });
  test("vencida → 401, cierra la sesión y revoca las conexiones (latido tardío no la revive)", async () => {
    h.expired = true;
    const r = await POST(req());
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ expired: true });
    expect(h.close).toHaveBeenCalledWith({ tenantId: "t1", userId: "u1", sessionId: "s1", reason: "inactividad_web" });
    expect(h.signOut).toHaveBeenCalled();
  });
  test("pedido de otro sitio → 403", async () => {
    expect((await POST(req({ "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(h.check).not.toHaveBeenCalled();
  });
});
