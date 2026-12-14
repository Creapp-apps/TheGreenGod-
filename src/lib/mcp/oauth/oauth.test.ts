import { createHash } from "node:crypto";
import { beforeAll, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
beforeAll(() => {
  process.env.TENANT_HEADER_SECRET = "x".repeat(48);
});

import { readClient, registerClient, validRedirectUri } from "./clients";
import { checkAuthorize, checkRedeem, issueCode, resourceUrl } from "./flow";
import { sign, verify } from "./signed";

const ORIGIN = "https://ong.example";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const reg = () => {
  const r = registerClient({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] });
  if (!r.ok) throw new Error("x");
  return r.response.client_id as string;
};
const authQ = (o: Record<string, string | undefined> = {}) => ({ client_id: reg(), redirect_uri: "https://claude.ai/api/mcp/auth_callback", response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256", state: "abc", resource: resourceUrl(ORIGIN), ...o });

describe("firmas", () => {
  test("ida y vuelta; adulterado, de otro uso o mal formado no valen", () => {
    const s = sign("code", { a: 1 });
    expect(verify("code", s)).toEqual({ a: 1 });
    expect(verify("client", s)).toBeNull();
    expect(verify("code", s.replace(/.$/, (c) => (c === "A" ? "B" : "A")))).toBeNull();
    expect(verify("code", "basura")).toBeNull();
    expect(verify("code", `${s}.x`)).toBeNull();
  });
});

describe("registro de clientes", () => {
  test("redirecciones: https o localhost, exactas, sin fragmento ni credenciales", () => {
    expect(validRedirectUri("https://claude.ai/cb")).toBe(true);
    expect(validRedirectUri("http://localhost:8080/cb")).toBe(true);
    for (const u of ["http://evil.com/cb", "https://evil.com/cb", "https://claude.ai.evil.com/cb", "javascript:alert(1)", "https://a.com/cb#x", "https://u:p@a.com/cb", "no-url", 5]) expect(validRedirectUri(u)).toBe(false);
  });
  test("registra, devuelve cliente público y se puede leer; sin redirecciones o con más de 5 se rechaza", () => {
    const r = registerClient({ client_name: "Claude<b>", redirect_uris: ["https://claude.ai/cb"] });
    expect(r.ok && r.response.token_endpoint_auth_method).toBe("none");
    expect(readClient(r.ok ? r.response.client_id : null)).toEqual({ name: "Claudeb", redirectUris: ["https://claude.ai/cb"] });
    expect(registerClient({ redirect_uris: [] }).ok).toBe(false);
    expect(registerClient({ redirect_uris: Array(6).fill("https://a.com/cb") }).ok).toBe(false);
    expect(registerClient({ redirect_uris: ["https://evil.com/cb"] })).toEqual({ ok: false, error: "invalid_redirect_uri" });
    expect(readClient("tggc_falso.falso")).toBeNull();
    expect(readClient(undefined)).toBeNull();
  });
});

describe("pedido de autorización", () => {
  test("válido", () => expect(checkAuthorize(authQ(), ORIGIN).ok).toBe(true));
  test.each([
    ["redirección no registrada", { redirect_uri: "https://claude.ai/otra" }, "redireccion_invalida"],
    ["cliente inventado", { client_id: "tggc_x.y" }, "cliente_invalido"],
    ["response_type", { response_type: "token" }, "tipo_invalido"],
    ["sin PKCE", { code_challenge: undefined }, "pkce_invalido"],
    ["PKCE plain", { code_challenge_method: "plain" }, "pkce_invalido"],
    ["recurso de otro servidor", { resource: "https://otro.example/api/mcp" }, "recurso_invalido"],
  ])("%s se rechaza", (_n, o, error) => expect(checkAuthorize(authQ(o as Record<string, string | undefined>), ORIGIN)).toEqual({ ok: false, error }));
});

describe("lo que lleva el código y el client_id", () => {
  test("el código no lleva sesión, IP ni user agent", () => {
    const c = checkAuthorize(authQ(), ORIGIN);
    if (!c.ok) throw new Error("x");
    const payload = JSON.parse(Buffer.from(issueCode({ connectionId: "c", req: c.req, origin: ORIGIN }).split(".")[0], "base64url").toString());
    expect(Object.keys(payload).sort()).toEqual(["ch", "ci", "cid", "exp", "res", "ru"]);
    expect(payload.ci).not.toContain("tggc_");
  });
  test("un client_id grande (5 redirecciones de 300) igual canjea", () => {
    const uris = Array.from({ length: 5 }, (_, i) => `https://claude.ai/${i}${"a".repeat(270)}`);
    const r = registerClient({ client_name: "Claude", redirect_uris: uris });
    if (!r.ok) throw new Error("x");
    const clientId = r.response.client_id as string;
    const c = checkAuthorize({ client_id: clientId, redirect_uri: uris[4], response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256" }, ORIGIN);
    if (!c.ok) throw new Error("x");
    const code = issueCode({ connectionId: "c", req: c.req, origin: ORIGIN });
    expect(checkRedeem({ code, code_verifier: VERIFIER, redirect_uri: uris[4], client_id: clientId }, ORIGIN)).toEqual({ ok: true, connectionId: "c" });
  });
  test("MCP_OAUTH_SECRET propio: rotar el secreto de ruteo no invalida los client_id", () => {
    process.env.MCP_OAUTH_SECRET = "o".repeat(40);
    const id = reg();
    process.env.TENANT_HEADER_SECRET = "y".repeat(48);
    expect(readClient(id)).not.toBeNull();
    delete process.env.MCP_OAUTH_SECRET;
    expect(readClient(id)).toBeNull(); // sin secreto propio vuelve a depender del de ruteo
    process.env.TENANT_HEADER_SECRET = "x".repeat(48);
  });
});

describe("canje del código", () => {
  const code = (now = Date.now()) => {
    const q = authQ();
    const c = checkAuthorize(q, ORIGIN);
    if (!c.ok) throw new Error("x");
    return { code: issueCode({ connectionId: "conn-1", req: c.req, origin: ORIGIN, now }), q };
  };
  const form = (c: ReturnType<typeof code>, o: Record<string, string | undefined> = {}) => ({ code: c.code, code_verifier: VERIFIER, redirect_uri: c.q.redirect_uri, client_id: c.q.client_id, resource: resourceUrl(ORIGIN), ...o });

  test("válido: devuelve la conexión", () => expect(checkRedeem(form(code()), ORIGIN)).toEqual({ ok: true, connectionId: "conn-1" }));
  test("vence a los 60 s", () => {
    const c = code(1000);
    expect(checkRedeem(form(c), ORIGIN, 1000 + 59_999).ok).toBe(true);
    expect(checkRedeem(form(c), ORIGIN, 1000 + 60_001)).toEqual({ ok: false, error: "invalid_grant" });
  });
  test("verifier equivocado, redirect o cliente distintos, código adulterado: invalid_grant", () => {
    const c = code();
    for (const o of [{ code_verifier: "w".repeat(50) }, { redirect_uri: "https://claude.ai/otra" }, { client_id: "tggc_otro.x" }, { code: `${c.code}x` }]) expect(checkRedeem(form(c, o), ORIGIN)).toEqual({ ok: false, error: "invalid_grant" });
  });
  test("recurso de otro servidor: invalid_target; faltan campos: invalid_request", () => {
    const c = code();
    expect(checkRedeem(form(c, { resource: "https://otro.example/api/mcp" }), ORIGIN)).toEqual({ ok: false, error: "invalid_target" });
    expect(checkRedeem(form(c, { code_verifier: undefined }), ORIGIN)).toEqual({ ok: false, error: "invalid_request" });
  });
  test("un código de otra ONG (otro origin) no se canjea acá", () => expect(checkRedeem(form(code()), "https://otra.example")).toEqual({ ok: false, error: "invalid_target" }));
});
