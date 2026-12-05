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

// fetch simulado por ruta (sin query): path -> respuesta
const route = (table: Record<string, () => Response>) =>
  fetchMock.mockImplementation(async (url: string) => {
    const path = String(url).replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+/, "").split("?")[0];
    const r = table[path];
    return r ? r() : json(404, { error: { code: 100 } });
  });
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

describe("verifyMetaOwnership", () => {
  test("page_id listado en /me/accounts devuelve ok; el token va solo en el header", async () => {
    route({ "/me/accounts": () => json(200, { data: [{ id: "111111" }, { id: "123456" }] }) });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain(TOKEN);
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("token de página: /me devuelve ese id", async () => {
    route({ "/me/accounts": () => json(400, { error: { code: 100 } }), "/me": () => json(200, { id: "123456" }) });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: true });
  });

  test("Página pública legible con token ajeno devuelve not_owner", async () => {
    route({
      "/me/accounts": () => json(200, { data: [{ id: "111111" }] }),
      "/me": () => json(200, { id: "777777" }),
      "/123456": () => json(200, { id: "123456" }), // la página es pública: Graph la lee con cualquier token
    });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { page_id: "123456" } })).toEqual({ ok: false, reason: "not_owner", field: "page_id" });
  });

  test("ig_user_id debe ser el instagram_business_account de la Página (nueva o guardada)", async () => {
    route({ "/123456": () => json(200, { id: "123456", instagram_business_account: { id: "17841400000000000" } }) });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { ig_user_id: "17841400000000000" }, stored: { page_id: "123456" } })).toEqual({ ok: true });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { ig_user_id: "17841499999999999" }, stored: { page_id: "123456" } })).toEqual({ ok: false, reason: "not_owner", field: "ig_user_id" });
  });

  test("ig_user_id sin Página padre: missing_parent, sin llamar a Graph", async () => {
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { ig_user_id: "17841400000000000" } })).toEqual({ ok: false, reason: "missing_parent", field: "ig_user_id", parent: "page_id" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("waba_id: 200 en /{waba}/phone_numbers es ok; 403 es not_owner", async () => {
    route({ "/555555/phone_numbers": () => json(200, { data: [] }), "/666666/phone_numbers": () => json(403, { error: { code: 200 } }) });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } })).toEqual({ ok: true });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "666666" } })).toEqual({ ok: false, reason: "not_owner", field: "waba_id" });
  });

  test("phone_number_id debe estar en los números de la WABA (nueva o guardada); sin WABA, missing_parent", async () => {
    route({ "/555555/phone_numbers": () => json(200, { data: [{ id: "100100" }] }) });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { phone_number_id: "100100" }, stored: { waba_id: "555555" } })).toEqual({ ok: true });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { phone_number_id: "200200" }, stored: { waba_id: "555555" } })).toEqual({ ok: false, reason: "not_owner", field: "phone_number_id" });
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { phone_number_id: "100100" } })).toMatchObject({ ok: false, reason: "missing_parent", parent: "waba_id" });
  });

  test("token vencido (190, 10 o 401) devuelve invalid_token", async () => {
    for (const r of [() => json(400, { error: { code: 190 } }), () => json(403, { error: { code: 10 } }), () => json(401, {})]) {
      route({ "/555555/phone_numbers": r });
      expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } })).toEqual({ ok: false, reason: "invalid_token" });
    }
  });

  test("límites de uso (4/17/32/613) son unavailable, no not_owner", async () => {
    for (const code of [4, 17, 32, 613]) {
      route({ "/555555/phone_numbers": () => json(400, { error: { code } }) });
      expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } })).toEqual({ ok: false, reason: "unavailable" });
    }
  });

  test("5xx y timeout devuelven unavailable tras un solo reintento", async () => {
    fetchMock.mockResolvedValue(json(503, {}));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } })).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } })).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("un 5xx seguido de éxito se recupera; un 4xx no se reintenta", async () => {
    fetchMock.mockResolvedValueOnce(json(500, {})).mockResolvedValueOnce(json(200, { data: [] }));
    expect(await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } })).toEqual({ ok: true });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json(403, {}));
    await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("no se verifica un id que no cambió respecto de lo guardado", async () => {
    route({ "/me/accounts": () => json(200, { data: [{ id: "222222" }] }) });
    const r = await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "111111", page_id: "222222" }, stored: { waba_id: "111111" } });
    expect(r).toEqual({ ok: true });
    expect(urls().every((u) => !u.includes("/111111"))).toBe(true);
  });

  test("ningún log contiene el token", async () => {
    fetchMock.mockRejectedValueOnce(new Error(`fallo con ${TOKEN}`)).mockResolvedValueOnce(json(400, { error: { code: 190, message: TOKEN } }));
    await verifyMetaOwnership({ graphToken: TOKEN, identifiers: { waba_id: "555555" } });
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
  });
});
