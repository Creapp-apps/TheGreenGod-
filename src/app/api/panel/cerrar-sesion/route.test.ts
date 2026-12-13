import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ session: { id: "u1", email: null, tenantId: "t1", sessionId: "s1" } as null | object, close: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({ getVerifiedSession: async () => h.session }));
vi.mock("@/lib/mcp/session-guard", () => ({ closePanelSession: (a: unknown) => h.close(a) }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({ auth: { signOut: h.signOut } }) }));

import { GET } from "./route";

const call = (q: string) => GET(new Request(`https://x.test/api/panel/cerrar-sesion${q}`));
beforeEach(() => {
  h.session = { id: "u1", email: null, tenantId: "t1", sessionId: "s1" };
  h.close.mockClear();
  h.signOut.mockClear();
});

describe("GET /api/panel/cerrar-sesion", () => {
  test("inactividad: revoca con inactividad_web, cierra sesión y va a /login?aviso=inactividad", async () => {
    const r = await call("?motivo=inactividad");
    expect(r.status).toBe(307);
    expect(new URL(r.headers.get("location")!).pathname + new URL(r.headers.get("location")!).search).toBe("/login?aviso=inactividad");
    expect(h.close).toHaveBeenCalledWith({ tenantId: "t1", userId: "u1", sessionId: "s1", reason: "inactividad_web" });
    expect(h.signOut).toHaveBeenCalled();
  });
  test("motivo inválido o ausente → manual y /login?aviso=sesion-cerrada (nunca redirige a un destino del pedido)", async () => {
    const r = await call("?motivo=//evil.com&next=https://evil.com");
    expect(new URL(r.headers.get("location")!).host).toBe("x.test");
    expect(new URL(r.headers.get("location")!).search).toBe("?aviso=sesion-cerrada");
    expect(h.close).toHaveBeenCalledWith(expect.objectContaining({ reason: "cierre_sesion" }));
  });
  test("sin sesión igual cierra y redirige al login", async () => {
    h.session = null;
    const r = await call("");
    expect(r.status).toBe(307);
    expect(h.close).not.toHaveBeenCalled();
    expect(h.signOut).toHaveBeenCalled();
  });
});
