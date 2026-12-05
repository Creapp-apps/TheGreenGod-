import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

const list = vi.hoisted(() => vi.fn());
const getMetaCreds = vi.hoisted(() => vi.fn());
const pollInstagram = vi.hoisted(() => vi.fn());
const markPolled = vi.hoisted(() => vi.fn());
const markOk = vi.hoisted(() => vi.fn());
const markError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/integrations/service", () => ({
  listActiveMetaTenants: list,
  markPolled,
  markIntegrationOk: markOk,
  markIntegrationError: markError,
}));
vi.mock("@/lib/integrations/meta", () => ({ getMetaCreds }));
vi.mock("@/lib/meta/instagram-poll", () => ({ pollInstagram }));

import { GET, IG_SYNC_BATCH } from "./route";

const req = (auth?: string) => new Request("http://x/api/cron/instagram-sync", { headers: auth ? { authorization: auth } : {} });
const run = () => GET(req("Bearer s3cret"));
const tenants = (...ids: string[]) => ids.map((tenantId) => ({ tenantId, publicIdentifiers: {} }));

beforeEach(() => {
  process.env.CRON_SECRET = "s3cret";
  list.mockReset().mockResolvedValue(tenants(A));
  getMetaCreds.mockReset().mockImplementation(async (id: string) => ({ graphToken: `tok-${id}`, igUserId: `ig-${id}`, appSecret: "s", verifyToken: "v" }));
  pollInstagram.mockReset().mockResolvedValue(1);
  markPolled.mockReset().mockResolvedValue(undefined);
  markOk.mockReset().mockResolvedValue(undefined);
  markError.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.useRealTimers());

describe("GET /api/cron/instagram-sync", () => {
  it("getMetaCreds que rechaza: la ONG se marca como sondeada y las demás siguen", async () => {
    list.mockResolvedValue(tenants(A, B));
    getMetaCreds.mockImplementation(async (id: string) => {
      if (id === A) throw new Error("descifrado");
      return { graphToken: "t", igUserId: "ig", appSecret: "s", verifyToken: "v" };
    });
    expect(await (await run()).json()).toEqual({ polled: 1, failed: 1, skipped: 0 });
    expect(markPolled.mock.calls.map((c) => c[0]).sort()).toEqual([A, B]);
  });

  it("ONG sin ig_user_id también se marca como sondeada", async () => {
    getMetaCreds.mockResolvedValue({ graphToken: "t", appSecret: "s", verifyToken: "v" });
    await run();
    expect(markPolled).toHaveBeenCalledWith(A, "meta");
  });

  it("una ONG que cuelga se corta a 12 s, se marca sondeada y B se procesa", async () => {
    vi.useFakeTimers();
    list.mockResolvedValue(tenants(A, B));
    pollInstagram.mockImplementation((id: string) => (id === A ? new Promise(() => {}) : Promise.resolve(1)));
    const p = run();
    await vi.advanceTimersByTimeAsync(12_000);
    const res = await p;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ polled: 1, failed: 1, skipped: 0 });
    expect(markPolled).toHaveBeenCalledWith(A, "meta");
    expect(pollInstagram.mock.calls.find((c) => c[0] === A)![3].aborted).toBe(true);
  });

  it("401 sin secret y 401 con secret erróneo", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req("Bearer nope"))).status).toBe(401);
    expect(list).not.toHaveBeenCalled();
    expect(pollInstagram).not.toHaveBeenCalled();
  });

  it("procesa solo ONG de listActiveMetaTenants con ig, en lote acotado", async () => {
    list.mockResolvedValue(tenants(A, B));
    expect(await (await run()).json()).toEqual({ polled: 2, failed: 0, skipped: 0 });
    expect(list).toHaveBeenCalledWith({ requireIg: true, limit: IG_SYNC_BATCH });
    expect(IG_SYNC_BATCH).toBe(40);
    expect(pollInstagram.mock.calls.map((c) => c[0]).sort()).toEqual([A, B]);
  });

  it("una ONG que lanza no frena a las demás y queda marcada como sondeada", async () => {
    list.mockResolvedValue(tenants(A, B, C));
    pollInstagram.mockImplementation(async (id: string) => {
      if (id === B) throw Object.assign(new Error("token vencido"), { status: 400, graphCode: 190 });
      return 1;
    });
    const res = await run();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ polled: 2, failed: 1, skipped: 0 });
    expect(markPolled.mock.calls.map((c) => c[0]).sort()).toEqual([A, B, C]);
    expect(markError).toHaveBeenCalledWith(B, "meta");
    expect(markOk).toHaveBeenCalledTimes(2);
  });

  it("429, 5xx, red o abort no marcan la integración en error", async () => {
    list.mockResolvedValue(tenants(A, B, C));
    pollInstagram.mockImplementation(async (id: string) => {
      if (id === A) throw Object.assign(new Error("rate limit"), { status: 429, graphCode: 4 });
      if (id === B) throw Object.assign(new Error("boom"), { status: 503 });
      throw new DOMException("aborted", "AbortError");
    });
    const res = await run();
    expect(await res.json()).toEqual({ polled: 0, failed: 3, skipped: 0 });
    expect(markError).not.toHaveBeenCalled();
  });

  it("ONG sin ig_user_id no se consulta", async () => {
    list.mockResolvedValue(tenants(A, B));
    getMetaCreds.mockImplementation(async (id: string) => ({ graphToken: "t", appSecret: "s", verifyToken: "v", igUserId: id === A ? undefined : "ig-b" }));
    expect(await (await run()).json()).toEqual({ polled: 1, failed: 0, skipped: 1 });
    expect(pollInstagram.mock.calls.map((c) => c[0])).toEqual([B]);
  });

  it("las ONG sin pollear van primero (se respeta el orden de listActiveMetaTenants)", async () => {
    list.mockResolvedValue(tenants(C, A, B)); // el servicio ordena por last_polled_at, nulos primero
    getMetaCreds.mockClear();
    await run();
    expect(getMetaCreds.mock.calls.map((c) => c[0])).toEqual([C, A, B]);
  });

  it("usa las credenciales de cada ONG (dos ONG, dos tokens)", async () => {
    list.mockResolvedValue(tenants(A, B));
    await run();
    const tokens = Object.fromEntries(pollInstagram.mock.calls.map((c) => [c[0], c[1].graphToken]));
    expect(tokens).toEqual({ [A]: `tok-${A}`, [B]: `tok-${B}` });
  });

  it("500 si falla el listado o todas fallan", async () => {
    list.mockRejectedValue(new Error("db"));
    expect((await run()).status).toBe(500);
    list.mockResolvedValue(tenants(A));
    pollInstagram.mockRejectedValue(new Error("x"));
    expect((await run()).status).toBe(500);
  });

  it("la respuesta no incluye ids ni tokens", async () => {
    list.mockResolvedValue(tenants(A, B));
    pollInstagram.mockRejectedValueOnce(new Error(`token tok-${A}`));
    const text = JSON.stringify(await (await run()).json());
    expect(text).not.toMatch(/tok-|ig-|1111|2222/);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["failed", "polled", "skipped"]);
  });
});
