import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const U = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BASE = "https://x.supabase.co/storage/v1/object/public/landing-media";
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (t: string) => ({ publicUrl: (b: string, p: string) => `https://x.supabase.co/storage/v1/object/public/${b}/${p}` + (t ? "" : "") }),
}));
const { fetchLogoBytes } = await import("./logo-bytes");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const own = `${BASE}/${A}/brand/mark-${U}.png`;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(PNG, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("fetchLogoBytes", () => {
  test("logo propio PNG: devuelve los bytes", async () => {
    expect(await fetchLogoBytes(own, A)).toEqual(PNG);
  });
  test.each([
    ["null", null],
    ["logo de otra ONG", `${BASE}/${B}/brand/mark-${U}.png`],
    ["host externo", `https://evil.test/storage/v1/object/public/landing-media/${A}/brand/mark-${U}.png`],
    ["ruta fuera de brand/", `${BASE}/${A}/otra/mark-${U}.png`],
    ["esquema no http", `file:///etc/passwd`],
    ["con query", `${own}?x=1`],
    ["no es URL", "no es url"],
  ])("%s: null y sin pedir a la red", async (_n, url) => {
    expect(await fetchLogoBytes(url as string | null, A)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test("WebP, HTML o error HTTP: null", async () => {
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])));
    expect(await fetchLogoBytes(own, A)).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("<html>"));
    expect(await fetchLogoBytes(own, A)).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("x", { status: 404 }));
    expect(await fetchLogoBytes(own, A)).toBeNull();
  });
  test("más de 512 KB: null", async () => {
    const big = new Uint8Array(512_001);
    big.set(PNG);
    fetchMock.mockResolvedValueOnce(new Response(big));
    expect(await fetchLogoBytes(own, A)).toBeNull();
  });
  test("la red falla o vence: null, no lanza", async () => {
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    expect(await fetchLogoBytes(own, A)).toBeNull();
  });
  test("pide sin seguir redirecciones y con señal de tiempo", async () => {
    await fetchLogoBytes(own, A);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeDefined();
  });
});
