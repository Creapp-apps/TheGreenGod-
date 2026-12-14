import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({
  role: "presidente" as string,
  sessionId: "s1" as string | null,
  enabled: true,
  conn: null as null | { id: string; user_id: string; status: string },
  calls: [] as [string, unknown[]][],
  live: 0,
}));
const rec = (name: string) => (...a: unknown[]) => {
  h.calls.push([name, a]);
  return Promise.resolve();
};
const me = () => ({ id: "u1", role: h.role, full_name: "Ana", doctor_id: null, active: true, tenantId: "t1" });
vi.mock("@/lib/auth/roles", () => ({
  requireStaff: async () => me(),
  requirePermission: async (p: string) => {
    if (p === "ajustes" && h.role !== "presidente") throw new Error("REDIRECT");
    return me();
  },
  getSessionId: async () => h.sessionId,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "tgg.test", "x-forwarded-proto": "https" }) }));
vi.mock("@/lib/mcp/settings", () => ({
  getMcpSettings: async () => ({ enabled: h.enabled, orgNoticeVersion: null, limits: {} }),
  setMcpEnabled: (a: unknown) => rec("setMcpEnabled")(a),
  setLimits: async (t: string, i: unknown) => (rec("setLimits")(t, i), { sessionIdleMin: 20, connectionIdleMin: 10, maxLifeMin: 480, pendingTtlMin: 10 }),
}));
vi.mock("@/lib/identity/login", () => ({ clientIp: () => "1.2.3.4" }));
const auth = vi.hoisted(() => ({ result: "ok" as string }));
vi.mock("@/lib/mcp/proposals", () => ({ decideProposal: async (a: unknown) => (rec("decide")(a), { ok: true }) }));
vi.mock("@/lib/mcp/store", () => ({
  authorizeConnection: async (a: unknown) => (rec("authorize")(a), auth.result),
  countLiveConnections: async () => h.live,
  MAX_LIVE_CONNECTIONS: 3,
  createPendingConnection: async (a: unknown) => (rec("create")(a), { id: "c1", token: "tgg_mcp_" + "A".repeat(43), pendingExpiresAt: "x" }),
  getConnection: async () => h.conn,
  endConnection: (a: unknown) => rec("endConnection")(a),
  endUserConnections: async (...a: unknown[]) => (rec("endUser")(...a), 2),
  endTenantConnections: async (...a: unknown[]) => (rec("endTenant")(...a), 3),
}));

import { approveOAuthAction, approveProposalAction, authorizeConnectionAction, rejectProposalAction, createConnectionAction, revokeAllAction, revokeAllMineAction, revokeConnectionAction, saveLimitsAction, setMcpEnabledAction } from "./actions";
import { CONSIDERACIONES_VERSION, ORG_NOTICE_VERSION } from "@/lib/mcp/consideraciones";
import { registerClient } from "@/lib/mcp/oauth/clients";

const names = () => h.calls.map((c) => c[0]);
beforeEach(() => {
  h.role = "presidente";
  h.sessionId = "s1";
  h.enabled = true;
  h.conn = null;
  h.calls = [];
  h.live = 0;
  auth.result = "ok";
});

describe("activar y límites (solo Presidencia)", () => {
  test("activar sin aceptar el aviso → error y no cambia nada", async () => {
    expect(await setMcpEnabledAction({ enabled: true, acceptNotice: false })).toEqual({ ok: false, error: "falta_aceptar" });
    expect(names()).not.toContain("setMcpEnabled");
  });
  test("activar aceptando guarda la versión del aviso; apagar no lo pide", async () => {
    expect((await setMcpEnabledAction({ enabled: true, acceptNotice: true })).ok).toBe(true);
    expect(h.calls[0][1][0]).toMatchObject({ tenantId: "t1", enabled: true, userId: "u1", noticeVersion: ORG_NOTICE_VERSION });
    h.calls = [];
    expect((await setMcpEnabledAction({ enabled: false, acceptNotice: false })).ok).toBe(true);
    expect(h.calls[0][1][0]).toMatchObject({ enabled: false });
  });
  test("un rol que no es Presidencia no activa ni cambia límites", async () => {
    h.role = "administracion";
    await expect(setMcpEnabledAction({ enabled: true, acceptNotice: true })).rejects.toThrow();
    await expect(saveLimitsAction({ sessionIdleMin: 20, connectionIdleMin: 10 })).rejects.toThrow();
    expect(names()).toEqual([]);
  });
  test("guardar límites los pasa por la capa de ajustes", async () => {
    expect(await saveLimitsAction({ sessionIdleMin: 20, connectionIdleMin: 10 })).toMatchObject({ ok: true });
    expect(names()).toContain("setLimits");
  });
});

describe("crear conexión", () => {
  test("con MCP apagado → error", async () => {
    h.enabled = false;
    expect(await createConnectionAction({ label: "Claude" })).toEqual({ ok: false, error: "mcp_apagado" });
    expect(names()).not.toContain("create");
  });
  test("sin sesión web identificable → error", async () => {
    h.sessionId = null;
    expect(await createConnectionAction({ label: "Claude" })).toEqual({ ok: false, error: "sin_sesion" });
  });
  test("cualquier rol de staff puede conectar; devuelve el prompt con el token y el enlace de conexión", async () => {
    h.role = "medico";
    const r = await createConnectionAction({ label: "  Claude  " });
    expect(r.ok).toBe(true);
    expect(r.masterPrompt).toContain("tgg_mcp_");
    expect(r.masterPrompt).toContain("https://tgg.test/api/mcp");
    expect(r.connectUrl).toBe("https://tgg.test/admin/mcp/conexion/c1");
    expect(h.calls[0][1][0]).toMatchObject({ tenantId: "t1", userId: "u1", label: "Claude" });
  });
  test("con 3 conexiones vivas no deja crear otra", async () => {
    h.live = 3;
    expect(await createConnectionAction({ label: "Claude" })).toEqual({ ok: false, error: "demasiadas" });
    expect(names()).not.toContain("create");
  });
  test("etiqueta vacía → «Asistente»", async () => {
    await createConnectionAction({ label: "   " });
    expect(h.calls[0][1][0]).toMatchObject({ label: "Asistente" });
  });
});

describe("revocar", () => {
  test("la persona revoca la suya con motivo «manual»", async () => {
    h.role = "administracion";
    h.conn = { id: "c1", user_id: "u1", status: "activa" };
    expect((await revokeConnectionAction("c1")).ok).toBe(true);
    expect(h.calls[0][1][0]).toMatchObject({ id: "c1", reason: "manual", endedBy: "u1" });
  });
  test("un no-presidente no revoca la de otra persona; Presidencia sí, con motivo «presidencia»", async () => {
    h.conn = { id: "c1", user_id: "otra", status: "activa" };
    h.role = "administracion";
    expect((await revokeConnectionAction("c1")).ok).toBe(false);
    expect(names()).toEqual([]);
    h.role = "presidente";
    expect((await revokeConnectionAction("c1")).ok).toBe(true);
    expect(h.calls[0][1][0]).toMatchObject({ reason: "presidencia" });
  });
  test("conexión inexistente → ok:false", async () => {
    expect((await revokeConnectionAction("zz")).ok).toBe(false);
  });
  test("revocar todas las mías y revocar todas (solo Presidencia)", async () => {
    expect(await revokeAllMineAction()).toEqual({ ok: true, count: 2 });
    h.role = "tesoreria";
    await expect(revokeAllAction()).rejects.toThrow();
    h.role = "presidente";
    expect(await revokeAllAction()).toEqual({ ok: true, count: 3 });
  });
});

describe("authorizeConnectionAction", () => {
  const go = (o: Partial<{ id: string; consentVersion: string; accepted: boolean }> = {}) => authorizeConnectionAction({ id: "c1", consentVersion: CONSIDERACIONES_VERSION, accepted: true, ...o });
  test("sin «Acepto» → no_acepto y no autoriza", async () => {
    expect(await go({ accepted: false })).toEqual({ ok: false, error: "no_acepto" });
    expect(names()).not.toContain("authorize");
  });
  test("versión vieja del texto → version_vieja", async () => {
    expect(await go({ consentVersion: "1999-01-01.1" })).toEqual({ ok: false, error: "version_vieja" });
  });
  test("MCP apagado o sin sesión web identificable → no autoriza", async () => {
    h.enabled = false;
    expect(await go()).toEqual({ ok: false, error: "mcp_apagado" });
    h.enabled = true;
    h.sessionId = null;
    expect(await go()).toEqual({ ok: false, error: "sin_sesion" });
    expect(names()).not.toContain("authorize");
  });
  test("autoriza guardando persona, versión, IP, navegador y sesión web", async () => {
    expect(await go()).toEqual({ ok: true });
    expect(h.calls[0][1][0]).toMatchObject({ tenantId: "t1", userId: "u1", id: "c1", consentVersion: CONSIDERACIONES_VERSION, ip: "1.2.3.4", webSessionId: "s1" });
  });
  test("conexión de otra persona o inexistente → no_encontrada; vencida → vencida; doble clic → ok", async () => {
    auth.result = "no_encontrada";
    expect(await go()).toEqual({ ok: false, error: "no_encontrada" });
    auth.result = "vencida";
    expect(await go()).toEqual({ ok: false, error: "vencida" });
    auth.result = "ya_autorizada";
    expect(await go()).toEqual({ ok: true });
  });
});

describe("aprobar y rechazar propuestas", () => {
  test("usa la identidad y el rol de quien está en sesión, nunca datos del cliente", async () => {
    h.role = "administracion";
    await approveProposalAction("p1");
    await rejectProposalAction("p2");
    expect(h.calls[0][1][0]).toEqual({ tenantId: "t1", userId: "u1", role: "administracion", id: "p1", approve: true });
    expect(h.calls[1][1][0]).toMatchObject({ id: "p2", approve: false });
  });
});

describe("autorización OAuth (approveOAuthAction)", () => {
  const CB = "https://claude.ai/api/mcp/auth_callback";
  const params = (o: Record<string, string> = {}) => {
    process.env.TENANT_HEADER_SECRET = "x".repeat(48);
    const r = registerClient({ client_name: "Claude", redirect_uris: [CB] });
    if (!r.ok) throw new Error("x");
    return { client_id: r.response.client_id as string, redirect_uri: CB, response_type: "code", code_challenge: "c".repeat(43), code_challenge_method: "S256", state: "st1", ...o };
  };
  const ok = (o: Partial<Parameters<typeof approveOAuthAction>[0]> = {}) => ({ params: params(), consentVersion: CONSIDERACIONES_VERSION, accepted: true, ...o });

  test("aceptando crea la conexión pendiente y vuelve a la redirección registrada con código y state", async () => {
    const r = await approveOAuthAction(ok());
    expect(r.ok).toBe(true);
    const u = new URL(r.redirectTo!);
    expect(`${u.origin}${u.pathname}`).toBe(CB);
    expect(u.searchParams.get("state")).toBe("st1");
    expect(u.searchParams.get("code")).toBeTruthy();
    expect(names()).toContain("create");
    expect(names()).not.toContain("authorize");
    expect(h.calls.find((c) => c[0] === "create")![1][0]).toMatchObject({ tenantId: "t1", userId: "u1", label: "Claude", webSessionId: "s1", pendingTtlSec: 120, consentVersion: CONSIDERACIONES_VERSION });
  });
  test("sin aceptar, versión vieja, MCP apagado, sin sesión o con 3 vivas: no crea nada", async () => {
    for (const [o, error] of [
      [{ accepted: false }, "no_acepto"],
      [{ consentVersion: "vieja" }, "version_vieja"],
    ] as const) expect(await approveOAuthAction(ok(o))).toEqual({ ok: false, error });
    h.enabled = false;
    expect(await approveOAuthAction(ok())).toEqual({ ok: false, error: "mcp_apagado" });
    h.enabled = true;
    h.sessionId = null;
    expect(await approveOAuthAction(ok())).toEqual({ ok: false, error: "sin_sesion" });
    h.sessionId = "s1";
    h.live = 3;
    expect(await approveOAuthAction(ok())).toEqual({ ok: false, error: "demasiadas" });
    expect(names()).not.toContain("create");
  });
  test("pedido adulterado (redirección ajena) se rechaza sin redirigir", async () => {
    expect(await approveOAuthAction(ok({ params: params({ redirect_uri: "https://evil.example/cb" }) }))).toEqual({ ok: false, error: "redireccion_invalida" });
    expect(names()).not.toContain("create");
  });
  test("cancelar vuelve con access_denied y no crea conexión", async () => {
    const r = await approveOAuthAction(ok({ deny: true, accepted: false }));
    expect(new URL(r.redirectTo!).searchParams.get("error")).toBe("access_denied");
    expect(names()).not.toContain("create");
  });
});
