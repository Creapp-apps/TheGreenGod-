import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), tenant: vi.fn() }));
vi.mock("@/lib/tenant/current", () => ({ getTenant: () => h.tenant() }));
vi.mock("@/lib/mcp/principal", () => ({ authenticate: (a: unknown) => h.auth(a) }));
vi.mock("@/lib/mcp/rpc", () => ({ handleRpc: (a: unknown) => h.rpc(a) }));
vi.mock("@/lib/mcp/tools", () => ({ ALL_TOOLS: [] }));

import { DELETE, GET, POST } from "./route";

const TOKEN = "tgg_mcp_" + "A".repeat(43);
const post = (body: unknown, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }, raw?: string) =>
  POST(new Request("https://tgg.test/api/mcp", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw ?? JSON.stringify(body) }));
const okAuth = { ok: true, principal: { tenantId: "t1", connectionId: "c1", profile: {} }, connection: { id: "c1" } };
const authFor = (id: string) => ({ ...okAuth, connection: { id } });
beforeEach(() => {
  h.auth.mockReset();
  h.rpc.mockReset();
  h.tenant.mockReset();
  h.tenant.mockResolvedValue({ id: "t1" });
  h.rpc.mockResolvedValue({ status: 200, json: { jsonrpc: "2.0", id: 1, result: {} } });
});

describe("POST /api/mcp", () => {
  test("sin credencial → 401 JSON con WWW-Authenticate (no redirige) y sin caché", async () => {
    h.auth.mockResolvedValue({ ok: false, status: 401, code: "no_autorizado" });
    const r = await post({}, {});
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain("Bearer");
    expect(await r.json()).toMatchObject({ error: "no_autorizado" });
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("vary")).toMatch(/Host/);
    expect(r.headers.get("vary")).toMatch(/Authorization/);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  test("conexión vencida / MCP desactivado / cuenta inactiva → su estado y un mensaje en español", async () => {
    for (const [code, status, frag] of [["vencida", 401, "venció"], ["desactivado", 403, "desactivad"], ["cuenta_inactiva", 403, "cuenta"]] as const) {
      h.auth.mockResolvedValue({ ok: false, status, code });
      const r = await post({});
      expect(r.status).toBe(status);
      expect(JSON.stringify(await r.json()).toLowerCase()).toContain(frag);
    }
  });
  test("la ONG sale del Host (getTenant), no de la cabecera; el pedido llega con el token", async () => {
    h.auth.mockResolvedValue(okAuth);
    await post({ jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: `Bearer ${TOKEN}`, "x-tenant-id": "otra-ong" });
    expect(h.auth).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", authorization: `Bearer ${TOKEN}` }));
  });
  test("conexión pendiente: igual se atiende (initialize y mensaje de autorización) con el enlace de conexión", async () => {
    h.auth.mockResolvedValue({ ok: false, status: 403, code: "pendiente", connection: { id: "c9" } });
    const r = await post({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(r.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith(expect.objectContaining({ connectUrl: "https://tgg.test/admin/mcp/conexion/c9" }));
  });
  test("JSON inválido → -32700; cuerpo enorme → 413", async () => {
    h.auth.mockResolvedValue(okAuth);
    const bad = await post(null, undefined, "{no json");
    expect(await bad.json()).toMatchObject({ error: { code: -32700 } });
    const big = await post(null, undefined, JSON.stringify({ x: "y".repeat(200_000) }));
    expect(big.status).toBe(413);
  });
  test("notificación → 202 sin cuerpo", async () => {
    h.auth.mockResolvedValue(okAuth);
    h.rpc.mockResolvedValue({ status: 202, json: null });
    const r = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(r.status).toBe(202);
    expect(await r.text()).toBe("");
  });
  test("más de 60 pedidos por minuto en una conexión → 429", async () => {
    h.auth.mockResolvedValue(authFor("c-rate"));
    let last = 200;
    for (let i = 0; i < 61; i++) last = (await post({ jsonrpc: "2.0", id: i, method: "ping" })).status;
    expect(last).toBe(429);
  });
  test("un lote de 10 llamadas cuenta como 10 contra el límite de la conexión", async () => {
    h.auth.mockResolvedValue(authFor("c-batch"));
    const batch = Array.from({ length: 10 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" }));
    const s: number[] = [];
    for (let i = 0; i < 7; i++) s.push((await post(batch)).status);
    expect(s.slice(0, 6)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(s[6]).toBe(429);
  });
  test("muchas credenciales inválidas desde una IP → 429 sin consultar más la base", async () => {
    h.auth.mockResolvedValue({ ok: false, status: 401, code: "no_autorizado" });
    const hdr = { authorization: `Bearer ${TOKEN}`, "x-forwarded-for": "9.9.9.9" };
    const s: number[] = [];
    for (let i = 0; i < 22; i++) s.push((await post({}, hdr)).status);
    expect(s.slice(0, 20).every((x) => x === 401)).toBe(true);
    expect(s[21]).toBe(429);
    const calls = h.auth.mock.calls.length;
    await post({}, hdr);
    expect(h.auth.mock.calls.length).toBe(calls);
  });
  test("sin ONG resuelta → 404 uniforme", async () => {
    h.tenant.mockRejectedValue(new Error("x"));
    expect((await post({})).status).toBe(404);
  });
});

describe("otros métodos", () => {
  test("GET y DELETE → 405 con Allow: POST", async () => {
    for (const f of [GET, DELETE]) {
      const r = await f();
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toBe("POST");
    }
  });
});
