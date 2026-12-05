import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DomainProviderError } from "./provider";
import { createVercelDomainProvider } from "./vercel";

// fetch simulado: nunca red. Un URL no simulado falla el test.
type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
let calls: Call[];
let routes: Record<string, { status: number; json?: unknown }>;
const fakeFetch = (async (url: string, init: RequestInit) => {
  calls.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body as string | undefined });
  const key = `${init.method} ${new URL(url).pathname}`;
  const r = routes[key];
  if (!r) throw new Error(`URL no simulada: ${key}`);
  return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.json ?? {} };
}) as unknown as typeof fetch;

const TOKEN = "tok_SECRETO_123";
const mk = (teamId: string | null = "T") => createVercelDomainProvider({ token: TOKEN, projectId: "P", teamId: teamId ?? undefined, fetch: fakeFetch });

beforeEach(() => {
  calls = [];
  routes = {};
  vi.stubGlobal("fetch", () => {
    throw new Error("red real");
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("createVercelDomainProvider", () => {
  test("add: POST /v10/projects/P/domains?teamId=T con Bearer y body { name }", async () => {
    routes["POST /v10/projects/P/domains"] = {
      status: 200,
      json: { verified: false, verification: [{ type: "TXT", domain: "_vercel.ong.org", value: "vc-domain-verify=ong.org,abc", reason: "x" }] },
    };
    routes["GET /v6/domains/ong.org/config"] = { status: 200, json: { misconfigured: true, recommendedCNAME: [{ rank: 2, value: "b.vercel-dns.com" }, { rank: 1, value: "a.vercel-dns.com" }], recommendedIPv4: [{ rank: 1, value: ["76.76.21.21"] }] } };
    const r = await mk().add("ong.org");
    expect(calls[0].url).toBe("https://api.vercel.com/v10/projects/P/domains?teamId=T");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(calls[0].body!)).toEqual({ name: "ong.org" });
    expect(r.records).toEqual([
      { type: "TXT", name: "_vercel.ong.org", value: "vc-domain-verify=ong.org,abc" },
      { type: "CNAME", name: "ong.org", value: "a.vercel-dns.com" },
      { type: "A", name: "ong.org", value: "76.76.21.21" },
    ]);
  });

  test("sin teamId no agrega el parámetro", async () => {
    routes["POST /v10/projects/P/domains"] = { status: 200, json: { verified: true } };
    routes["GET /v6/domains/ong.org/config"] = { status: 500 };
    await mk(null).add("ong.org");
    expect(calls[0].url).toBe("https://api.vercel.com/v10/projects/P/domains");
  });

  test("respuesta 409 de Vercel → error proveedor sin filtrar el token en el mensaje", async () => {
    routes["POST /v10/projects/P/domains"] = { status: 409, json: { error: { message: `token ${TOKEN}` } } };
    const e = await mk().add("ong.org").catch((x) => x);
    expect(e).toBeInstanceOf(DomainProviderError);
    expect(e.status).toBe(409);
    expect(e.message).not.toContain(TOKEN);
  });

  test("verify: POST /v9/projects/P/domains/{d}/verify; 200 verificado, 400 (TXT faltante) → verified=false, 500 lanza", async () => {
    const k = "POST /v9/projects/P/domains/ong.org/verify";
    routes[k] = { status: 200, json: { verified: true } };
    expect((await mk().verify("ong.org")).verified).toBe(true);
    expect(calls[0].url).toBe("https://api.vercel.com/v9/projects/P/domains/ong.org/verify?teamId=T");
    routes[k] = { status: 400, json: { error: { code: "missing_txt_record" } } };
    expect((await mk().verify("ong.org")).verified).toBe(false);
    routes[k] = { status: 500 };
    await expect(mk().verify("ong.org")).rejects.toBeInstanceOf(DomainProviderError);
  });

  test("config: GET /v6/domains/{d}/config; misconfigured explícito false = bien configurado", async () => {
    routes["GET /v6/domains/ong.org/config"] = { status: 200, json: { misconfigured: false, recommendedCNAME: [], recommendedIPv4: [] } };
    expect((await mk().config("ong.org")).misconfigured).toBe(false);
    expect(calls[0].url).toContain("projectIdOrName=P");
    expect(calls[0].url).toContain("teamId=T");
    routes["GET /v6/domains/ong.org/config"] = { status: 200, json: {} };
    expect((await mk().config("ong.org")).misconfigured).toBe(true); // ante la duda, mal configurado
  });

  test("remove: DELETE /v9/projects/P/domains/{d}; 404 no falla, 500 sí", async () => {
    const k = "DELETE /v9/projects/P/domains/ong.org";
    routes[k] = { status: 200 };
    await mk().remove("ong.org");
    expect(calls[0].method).toBe("DELETE");
    routes[k] = { status: 404 };
    await mk().remove("ong.org");
    routes[k] = { status: 500 };
    await expect(mk().remove("ong.org")).rejects.toBeInstanceOf(DomainProviderError);
  });

  test("timeout: cada llamada lleva AbortSignal; si no responde, error genérico sin token", async () => {
    let seen: AbortSignal | undefined;
    const hanging = ((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => {
        seen = init.signal as AbortSignal;
        seen.addEventListener("abort", () => rej(new Error(`abortado https://x?token=${TOKEN}`)));
      })) as unknown as typeof fetch;
    const p = createVercelDomainProvider({ token: TOKEN, projectId: "P", fetch: hanging, timeoutMs: 20 });
    const e = await p.verify("ong.org").catch((x) => x);
    expect(seen).toBeInstanceOf(AbortSignal);
    expect(e).toBeInstanceOf(DomainProviderError);
    expect(e.message).not.toContain(TOKEN);
    // la llamada normal también lleva señal (10 s por defecto)
    routes["DELETE /v9/projects/P/domains/ong.org"] = { status: 200 };
    await mk().remove("ong.org");
    expect(calls).toHaveLength(1);
  });

  test("el hostname va codificado en la ruta", async () => {
    routes["DELETE /v9/projects/P/domains/a%2Fb"] = { status: 200 };
    await mk().remove("a/b");
    expect(calls).toHaveLength(1);
  });
});
