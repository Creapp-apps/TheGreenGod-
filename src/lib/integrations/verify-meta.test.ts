import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { verifyMetaOwnership } from "./verify-meta";

const TOKEN = "EAAB-token-secreto-" + "z".repeat(20);
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
let fetchMock: ReturnType<typeof vi.fn>;
let logs: unknown[][];

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  logs = [];
  for (const m of ["log", "error", "warn", "info"] as const) vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verifyMetaOwnership", () => {
  test("id propio devuelve ok", async () => {
    fetchMock.mockResolvedValue(json(200, { id: "123456" }));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { phone_number_id: "123456" } })).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/123456\?fields=id$/);
    expect(String(url)).not.toContain(TOKEN);
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("id ajeno (Graph devuelve otro id o 403) devuelve not_owner con el campo", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { id: "999999" }));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: false, reason: "not_owner", field: "page_id" });
    for (const status of [400, 403, 404]) {
      fetchMock.mockResolvedValueOnce(json(status, { error: { code: 100 } }));
      expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { ig_user_id: "123456" } })).toEqual({ ok: false, reason: "not_owner", field: "ig_user_id" });
    }
  });

  test("token vencido (190, 10 o 401) devuelve invalid_token", async () => {
    fetchMock.mockResolvedValueOnce(json(400, { error: { code: 190 } }));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "123456" } })).toEqual({ ok: false, reason: "invalid_token" });
    fetchMock.mockResolvedValueOnce(json(403, { error: { code: 10 } }));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "123456" } })).toEqual({ ok: false, reason: "invalid_token" });
    fetchMock.mockResolvedValueOnce(json(401, {}));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "123456" } })).toEqual({ ok: false, reason: "invalid_token" });
  });

  test("5xx y timeout devuelven unavailable tras un solo reintento", async () => {
    fetchMock.mockResolvedValue(json(503, {}));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("un 5xx seguido de éxito se recupera con el reintento; un 4xx no se reintenta", async () => {
    fetchMock.mockResolvedValueOnce(json(500, {})).mockResolvedValueOnce(json(200, { id: "123456" }));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: true });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json(403, {}));
    await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("no se verifica un id que no cambió respecto de lo guardado", async () => {
    fetchMock.mockResolvedValue(json(200, { id: "222222" }));
    const r = await verifyMetaOwnership({
      graphToken: TOKEN,
      identifiers: { phone_number_id: "111111", page_id: "222222" },
      stored: { phone_number_id: "111111" },
    });
    expect(r).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/222222?");
  });

  test("ningún log contiene el token", async () => {
    fetchMock.mockRejectedValueOnce(new Error(`fallo con ${TOKEN}`)).mockResolvedValueOnce(json(400, { error: { code: 190, message: TOKEN } }));
    await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } });
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
  });
});
