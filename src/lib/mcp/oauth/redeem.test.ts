import { createHash } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "../testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown, enabled: true, notice: vi.fn() }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));
vi.mock("../settings", () => ({ getMcpSettings: async () => ({ enabled: h.enabled, orgNoticeVersion: null, limits: { maxLifeMin: 480 } }) }));
vi.mock("../notices", () => ({ noticeAuthorized: async (...a: unknown[]) => void h.notice(...a) }));
beforeAll(() => {
  process.env.TENANT_HEADER_SECRET = "x".repeat(48);
});

import { hashToken } from "../token";
import { registerClient } from "./clients";
import { checkAuthorize, issueCode, resourceUrl } from "./flow";
import { redeemCode } from "./redeem";

const T = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://ong.example";
const VERIFIER = "v".repeat(50);
const CB = "https://claude.ai/api/mcp/auth_callback";
let mem: MemoryDb;

const issue = (connId = "c1") => {
  const r = registerClient({ client_name: "Claude", redirect_uris: [CB] });
  if (!r.ok) throw new Error("x");
  const clientId = r.response.client_id as string;
  const c = checkAuthorize({ client_id: clientId, redirect_uri: CB, response_type: "code", code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"), code_challenge_method: "S256" }, ORIGIN);
  if (!c.ok) throw new Error("x");
  const code = issueCode({ connectionId: connId, req: c.req, origin: ORIGIN });
  return { grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: CB, client_id: clientId, resource: resourceUrl(ORIGIN) };
};

beforeEach(() => {
  h.enabled = true;
  h.notice.mockReset();
  mem = memoryDb(T, { mcp_connections: [{ id: "c1", user_id: "u1", label: "Claude", status: "pendiente", token_hash: "descartado", web_session_id: "sess", consent_version: "v1", auth_ip: "1.1.1.1", pending_expires_at: new Date(Date.now() + 600_000).toISOString() }] });
  h.mem = mem;
});

describe("canje del código", () => {
  test("activa la conexión con una credencial nueva atada a la sesión y avisa a la persona", async () => {
    const r = await redeemCode({ tenantId: T, form: issue(), origin: ORIGIN });
    expect(r.status).toBe(200);
    const body = r.body as { access_token: string; token_type: string; expires_in: number };
    expect(body.token_type).toBe("Bearer");
    expect(body.access_token).toMatch(/^tgg_mcp_/);
    expect(body.expires_in).toBe(480 * 60);
    const c = mem.tables.mcp_connections[0];
    expect(c).toMatchObject({ status: "activa", token_hash: hashToken(body.access_token), web_session_id: "sess", consent_version: "v1", auth_ip: "1.1.1.1" }); // lo guardó la aprobación, no viaja en el código
    expect(h.notice).toHaveBeenCalledWith(T, "u1", "Claude");
  });
  test("un solo uso: el segundo canje del mismo código falla y no cambia la credencial", async () => {
    const f = issue();
    const a = await redeemCode({ tenantId: T, form: f, origin: ORIGIN });
    const hash = mem.tables.mcp_connections[0].token_hash;
    const b = await redeemCode({ tenantId: T, form: f, origin: ORIGIN });
    expect(a.status).toBe(200);
    expect(b).toEqual({ status: 400, body: { error: "invalid_grant", error_description: undefined } });
    expect(mem.tables.mcp_connections[0].token_hash).toBe(hash);
  });
  test("conexión revocada o vencida entre medio: invalid_grant", async () => {
    mem.tables.mcp_connections[0].status = "revocada";
    expect((await redeemCode({ tenantId: T, form: issue(), origin: ORIGIN })).body).toMatchObject({ error: "invalid_grant" });
    mem.tables.mcp_connections[0].status = "pendiente";
    mem.tables.mcp_connections[0].pending_expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await redeemCode({ tenantId: T, form: issue(), origin: ORIGIN })).body).toMatchObject({ error: "invalid_grant" });
  });
  test("MCP apagado: no se entrega credencial", async () => {
    h.enabled = false;
    const r = await redeemCode({ tenantId: T, form: issue(), origin: ORIGIN });
    expect(r.body).toMatchObject({ error: "invalid_grant" });
    expect(mem.tables.mcp_connections[0].status).toBe("pendiente");
  });
  test("otra ONG no puede canjear una conexión ajena", async () => {
    h.mem = memoryDb("22222222-2222-4222-8222-222222222222", {});
    expect((await redeemCode({ tenantId: "22222222-2222-4222-8222-222222222222", form: issue(), origin: ORIGIN })).body).toMatchObject({ error: "invalid_grant" });
  });
  test("grant_type distinto o verifier malo", async () => {
    expect((await redeemCode({ tenantId: T, form: { ...issue(), grant_type: "password" }, origin: ORIGIN })).body).toMatchObject({ error: "unsupported_grant_type" });
    expect((await redeemCode({ tenantId: T, form: { ...issue(), code_verifier: "w".repeat(50) }, origin: ORIGIN })).body).toMatchObject({ error: "invalid_grant" });
  });
});

describe("tope de conexiones", () => {
  test("una pendiente vencida que el barrido no cerró no cuenta; una vigente y una activa sí", async () => {
    const { countLiveConnections } = await import("../store");
    const past = new Date(Date.now() - 1000).toISOString();
    const future = new Date(Date.now() + 60_000).toISOString();
    mem.tables.mcp_connections = [
      { id: "a", user_id: "u1", status: "pendiente", pending_expires_at: past },
      { id: "b", user_id: "u1", status: "pendiente", pending_expires_at: future },
      { id: "c", user_id: "u1", status: "activa", pending_expires_at: past },
      { id: "d", user_id: "u2", status: "activa", pending_expires_at: past },
    ].map((r) => ({ tenant_id: T, ...r }));
    expect(await countLiveConnections(T, "u1")).toBe(2);
  });
});
