import { createHmac } from "node:crypto";
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 13 de la Fase 5 (spec §12.7): webhook de Meta por ONG de punta a punta contra la base real, con el `handleEvent`
// y el bot reales. Solo `fetch` hacia Graph está simulado (se anota cada llamada con su Authorization); el resto del
// tráfico (PostgREST) pasa al fetch real.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const SECRET_A = "e2e-app-secret-de-A";
const SECRET_B = "e2e-app-secret-de-B";
const TOKEN_A = "e2e-graph-token-de-A";
const TOKEN_B = "e2e-graph-token-de-B";
const PHONE_A = "e2e-phone-A";
const PHONE_B = "e2e-phone-B";
const USER_A = "5491100001111";
const USER_B = "5491100002222";

let db: Client;
let svc: typeof import("@/lib/integrations/service");
let keyA = "";
let keyB = "";
let routeKeyed: typeof import("@/app/api/webhooks/meta/[webhookKey]/route");
const realFetch = globalThis.fetch;
const graphCalls: { url: string; auth: string }[] = [];
let n = 0;
const saved: Record<string, string | undefined> = {};
const ENV = [
  "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_JWT_SECRET",
  "TENANT_DB_MODE", "INTEGRATIONS_KEK_1", "INTEGRATIONS_KEK_CURRENT", "SITE_URL",
];

const sign = (raw: string, secret: string) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

function waPayload(phoneNumberId: string, from: string, msgId: string, body = "hola") {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ id: "waba", changes: [{ field: "messages", value: {
      metadata: { phone_number_id: phoneNumberId },
      contacts: [{ wa_id: from, profile: { name: "Contacto E2E" } }],
      messages: [{ from, id: msgId, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body } }],
    } }] }],
  });
}

async function post(key: string, raw: string, signature: string | null): Promise<Response> {
  const req = new Request(`http://localhost/api/webhooks/meta/${key}`, {
    method: "POST",
    headers: signature ? { "x-hub-signature-256": signature } : {},
    body: raw,
  });
  return routeKeyed.POST(req, { params: Promise.resolve({ webhookKey: key }) });
}

const count = async (table: "conversations" | "messages", tenantId: string, ext: string) =>
  Number(
    (await db.query(
      table === "conversations"
        ? "select count(*)::int as c from public.conversations where tenant_id = $1 and external_id = $2"
        : "select count(*)::int as c from public.messages where tenant_id = $1 and external_id = $2 and direction = 'in'",
      [tenantId, ext],
    )).rows[0].c,
  );
const outCount = async (tenantId: string) =>
  Number((await db.query("select count(*)::int as c from public.messages where tenant_id = $1 and direction = 'out'", [tenantId])).rows[0].c);
const clean = () =>
  db.query("delete from public.conversations where tenant_id = any($1::uuid[]) and external_id = any($2::text[])", [[A, B], [USER_A, USER_B]]);

beforeAll(async () => {
  for (const k of ENV) saved[k] = process.env[k];
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
  process.env.TENANT_DB_MODE = "filter";
  process.env.INTEGRATIONS_KEK_1 = Buffer.alloc(32, 5).toString("base64");
  process.env.INTEGRATIONS_KEK_CURRENT = "1";
  process.env.SITE_URL = "http://localhost:3000";
  await seedTenants();
  db = await getDb();
  svc = await import("@/lib/integrations/service");
  routeKeyed = await import("@/app/api/webhooks/meta/[webhookKey]/route");
  await db.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [[A, B]]);
  svc.invalidateIntegrationCache();
  keyA = (await svc.saveIntegration(A, "meta", { publicIdentifiers: { phone_number_id: PHONE_A }, secrets: { appSecret: SECRET_A, verifyToken: "vt-A", graphToken: TOKEN_A } })).webhookKey;
  keyB = (await svc.saveIntegration(B, "meta", { publicIdentifiers: { phone_number_id: PHONE_B }, secrets: { appSecret: SECRET_B, verifyToken: "vt-B", graphToken: TOKEN_B } })).webhookKey;
}, T);

beforeEach(async () => {
  graphCalls.length = 0;
  await clean();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://graph.facebook.com/")) {
      const headers = new Headers(init?.headers);
      graphCalls.push({ url, auth: headers.get("authorization") ?? "" });
      return new Response(JSON.stringify({ messages: [{ id: `wamid.out-${++n}` }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(input, init);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await clean().catch(() => {});
  await db?.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  await cleanupTenants();
}, T);

describe("webhook por ONG de punta a punta (§12.7)", () => {
  test("mensaje de A firmado con el secreto de A: crea la conversación solo en A y el bot responde con el token de A", async () => {
    const raw = waPayload(PHONE_A, USER_A, "wamid.e2e-a-1");
    const res = await post(keyA, raw, sign(raw, SECRET_A));
    expect(res.status).toBe(200);
    expect(await count("conversations", A, USER_A)).toBe(1);
    expect(await count("messages", A, "wamid.e2e-a-1")).toBe(1);
    expect(await count("conversations", B, USER_A)).toBe(0);
    expect(await count("messages", B, "wamid.e2e-a-1")).toBe(0);
    expect(graphCalls.length).toBeGreaterThanOrEqual(1);
    for (const c of graphCalls) expect(c.auth).toBe(`Bearer ${TOKEN_A}`);
    expect(await outCount(B)).toBe(0);
  }, T);

  test("replay del mismo external_id: no duplica mensajes ni vuelve a correr el bot", async () => {
    const raw = waPayload(PHONE_A, USER_A, "wamid.e2e-a-replay");
    const sig = sign(raw, SECRET_A);
    expect((await post(keyA, raw, sig)).status).toBe(200);
    const sent = graphCalls.length;
    const outs = await outCount(A);
    expect(sent).toBeGreaterThanOrEqual(1);
    expect((await post(keyA, raw, sig)).status).toBe(200);
    expect((await post(keyA, raw, sig)).status).toBe(200);
    expect(await count("messages", A, "wamid.e2e-a-replay")).toBe(1);
    expect(await count("conversations", A, USER_A)).toBe(1);
    expect(graphCalls.length).toBe(sent);
    expect(await outCount(A)).toBe(outs);
  }, T);

  test("mensaje de B a la URL de B usa el token de B y no toca a A", async () => {
    const raw = waPayload(PHONE_B, USER_B, "wamid.e2e-b-1");
    expect((await post(keyB, raw, sign(raw, SECRET_B))).status).toBe(200);
    expect(await count("conversations", B, USER_B)).toBe(1);
    expect(await count("conversations", A, USER_B)).toBe(0);
    expect(graphCalls.length).toBeGreaterThanOrEqual(1);
    for (const c of graphCalls) expect(c.auth).toBe(`Bearer ${TOKEN_B}`);
    expect(await outCount(A)).toBe(0);
  }, T);

  test("payload de B a la URL de A: firmado por B da 401; firmado con el secreto de A pero cuenta de B se descarta (200) sin crear nada", async () => {
    const raw = waPayload(PHONE_B, USER_B, "wamid.e2e-cross-1");
    const bad = await post(keyA, raw, sign(raw, SECRET_B));
    expect(bad.status).toBe(401);
    const dropped = await post(keyA, raw, sign(raw, SECRET_A));
    expect(dropped.status).toBe(200);
    for (const t of [A, B]) {
      expect(await count("conversations", t, USER_B)).toBe(0);
      expect(await count("messages", t, "wamid.e2e-cross-1")).toBe(0);
    }
    expect(graphCalls.length).toBe(0);
  }, T);

  test("la firma de A no valida sobre la URL de B; clave inexistente da 404", async () => {
    const raw = waPayload(PHONE_A, USER_A, "wamid.e2e-sig-1");
    expect((await post(keyB, raw, sign(raw, SECRET_A))).status).toBe(401);
    expect((await post(keyB, raw, null)).status).toBe(401);
    expect((await post("f".repeat(48), raw, sign(raw, SECRET_A))).status).toBe(404);
    for (const t of [A, B]) expect(await count("conversations", t, USER_A)).toBe(0);
    expect(graphCalls.length).toBe(0);
  }, T);

  test("secrets_encrypted de A pegado en la fila de B: getMetaCreds(B) lanza y el webhook de B responde 404 (nunca 500) sin procesar", async () => {
    const { getMetaCreds } = await import("@/lib/integrations/meta");
    await db.query(
      `update public.tenant_integrations b set secrets_encrypted = a.secrets_encrypted, key_version = a.key_version
       from public.tenant_integrations a where a.tenant_id = $1 and b.tenant_id = $2 and a.provider = 'meta' and b.provider = 'meta'`,
      [A, B],
    );
    svc.invalidateIntegrationCache();
    try {
      await expect(getMetaCreds(B)).rejects.toThrow("integrations_decrypt_failed");
      const raw = waPayload(PHONE_B, USER_B, "wamid.e2e-swap-1");
      // firmado con cualquiera de los dos secretos: el descifrado de B falla antes de mirar la firma
      for (const secret of [SECRET_A, SECRET_B]) {
        const res = await post(keyB, raw, sign(raw, secret));
        expect(res.status).toBe(404);
        expect(await res.text()).toBe("Not Found");
      }
      expect(await count("conversations", B, USER_B)).toBe(0);
      expect(graphCalls.length).toBe(0);
    } finally {
      await svc.saveIntegration(B, "meta", { publicIdentifiers: { phone_number_id: PHONE_B }, secrets: { appSecret: SECRET_B, verifyToken: "vt-B", graphToken: TOKEN_B } });
      svc.invalidateIntegrationCache();
    }
    const raw = waPayload(PHONE_B, USER_B, "wamid.e2e-swap-2");
    expect((await post(keyB, raw, sign(raw, SECRET_B))).status).toBe(200);
    expect(await count("conversations", B, USER_B)).toBe(1);
  }, T);
});
