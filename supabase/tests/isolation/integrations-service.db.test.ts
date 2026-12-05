import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 3 de la Fase 5: servicio de integraciones contra la base real (AAD por ONG, webhook_key, estado de la ONG).

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const FULL = { appSecret: "app-secret-1234", verifyToken: "verify-5678", graphToken: "graph-token-ABCD" };
let db: Client;
let svc: typeof import("@/lib/integrations/service");

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.INTEGRATIONS_KEK_1 = Buffer.alloc(32, 9).toString("base64");
  process.env.INTEGRATIONS_KEK_CURRENT = "1";
  svc = await import("@/lib/integrations/service");
  await seedTenants();
  db = await getDb();
}, T);

beforeEach(async () => {
  await db.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [[A, B]]);
  svc.invalidateIntegrationCache();
});

afterAll(async () => {
  await db?.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("servicio de integraciones (base real)", () => {
  test("getIntegrationSecrets(A) no devuelve nada de B", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: { phone_number_id: "wa-A" }, secrets: FULL });
    await svc.saveIntegration(B, "meta", { publicIdentifiers: { phone_number_id: "wa-B" }, secrets: { ...FULL, graphToken: "token-de-B-ZZZZ" } });
    const a = await svc.getIntegrationSecrets(A, "meta");
    expect(a?.row.tenantId).toBe(A);
    expect(a?.secrets.graphToken).toBe(FULL.graphToken);
    expect(JSON.stringify(a)).not.toContain("token-de-B");
    expect(JSON.stringify(a)).not.toContain("wa-B");
  });

  test("secretos de A copiados a la fila de B no se descifran (AAD)", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: { phone_number_id: "wa-A" }, secrets: FULL });
    await svc.saveIntegration(B, "meta", { publicIdentifiers: { phone_number_id: "wa-B" }, secrets: FULL });
    await db.query(
      `update public.tenant_integrations b set secrets_encrypted = a.secrets_encrypted, key_version = a.key_version
       from public.tenant_integrations a where a.tenant_id = $1 and b.tenant_id = $2`,
      [A, B],
    );
    svc.invalidateIntegrationCache();
    await expect(svc.getIntegrationSecrets(B, "meta")).rejects.toThrow("integrations_decrypt_failed");
  });

  test("findByWebhookKey con la clave de A devuelve A; ONG suspendida o integración desconectada -> null", async () => {
    const a = await svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    await svc.saveIntegration(B, "meta", { publicIdentifiers: {}, secrets: FULL });
    expect((await svc.findByWebhookKey(a.webhookKey))?.row.tenantId).toBe(A);
    expect(await svc.findByWebhookKey("no-existe")).toBeNull();

    await db.query("update public.tenants set status = 'suspended' where id = $1", [A]);
    try {
      expect(await svc.findByWebhookKey(a.webhookKey)).toBeNull();
    } finally {
      await db.query("update public.tenants set status = 'active' where id = $1", [A]);
    }
    await svc.disconnectIntegration(A, "meta");
    expect(await svc.findByWebhookKey(a.webhookKey)).toBeNull();
    expect((await svc.getIntegration(A, "meta"))?.webhookKey).toBe(a.webhookKey);
  });

  test("rotateWebhookKey cambia la clave: la vieja deja de resolver", async () => {
    const a = await svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    const nueva = await svc.rotateWebhookKey(A, "meta");
    expect(nueva).not.toBe(a.webhookKey);
    expect(await svc.findByWebhookKey(a.webhookKey)).toBeNull();
    expect((await svc.findByWebhookKey(nueva))?.row.tenantId).toBe(A);
  });

  test("listActiveMetaTenants: solo ONG activas con Meta conectada, nunca consultadas primero", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: { ig_user_id: "ig-A" }, secrets: FULL });
    await svc.saveIntegration(B, "meta", { publicIdentifiers: {}, secrets: FULL });
    await svc.markPolled(A, "meta");
    const mine = (l: { tenantId: string }[]) => l.filter((x) => x.tenantId === A || x.tenantId === B).map((x) => x.tenantId);
    expect(mine(await svc.listActiveMetaTenants({}))).toEqual([B, A]);
    expect(mine(await svc.listActiveMetaTenants({ requireIg: true }))).toEqual([A]);
    await db.query("update public.tenants set status = 'suspended' where id = $1", [B]);
    try {
      expect(mine(await svc.listActiveMetaTenants({}))).toEqual([A]);
    } finally {
      await db.query("update public.tenants set status = 'active' where id = $1", [B]);
    }
  });
});
