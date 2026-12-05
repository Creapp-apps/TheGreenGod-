import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Task 4 de la Fase 7: guardado de integraciones contra la base real (índice único de ids públicos, concurrencia optimista).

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

describe("guardado de integraciones (base real)", () => {
  test("dos ONG no pueden guardar el mismo phone_number_id (índice único)", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: { phone_number_id: "109876543210" }, secrets: FULL });
    await expect(svc.saveIntegration(B, "meta", { publicIdentifiers: { phone_number_id: "109876543210" }, secrets: FULL })).rejects.toThrow(/duplicate key|23505|unique/i);
    const { rows } = await db.query("select tenant_id from public.tenant_integrations where public_identifiers->>'phone_number_id' = '109876543210'");
    expect(rows.map((r) => r.tenant_id)).toEqual([A]);
  }, T);

  test("dos ONG no pueden guardar el mismo waba_id (índice único)", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: { waba_id: "309876543210" }, secrets: FULL });
    await expect(svc.saveIntegration(B, "meta", { publicIdentifiers: { waba_id: "309876543210" }, secrets: FULL })).rejects.toThrow(/duplicate key|23505|unique/i);
  }, T);

  test("guardados concurrentes de ids distintos conservan ambos", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    await Promise.all([
      svc.saveIntegration(A, "meta", { identifierPatch: { set: { page_id: "100000001" } }, secrets: {} }),
      svc.saveIntegration(A, "meta", { identifierPatch: { set: { ig_user_id: "200000002" } }, secrets: {} }),
    ]);
    expect((await svc.getIntegration(A, "meta"))?.publicIdentifiers).toEqual({ page_id: "100000001", ig_user_id: "200000002" });
  }, T);

  test("guardado concurrente real no pierde secretos", async () => {
    await svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    await Promise.all([
      svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { graphToken: "token-nuevo-AAAA" } }),
      svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { appSecret: "secret-nuevo-BBBB" } }),
      svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { verifyToken: "verify-nuevo-CCCC" } }),
    ]);
    svc.invalidateIntegrationCache();
    expect((await svc.getIntegrationSecrets(A, "meta"))?.secrets).toEqual({
      graphToken: "token-nuevo-AAAA",
      appSecret: "secret-nuevo-BBBB",
      verifyToken: "verify-nuevo-CCCC",
    });
  }, T);

  test("dos primeras escrituras concurrentes de la misma ONG: una crea y la otra actualiza, sin perder secretos", async () => {
    await Promise.all([
      svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { graphToken: "token-nuevo-AAAA" } }),
      svc.saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { appSecret: "secret-nuevo-BBBB" } }),
    ]);
    svc.invalidateIntegrationCache();
    expect((await svc.getIntegrationSecrets(A, "meta"))?.secrets).toEqual({ graphToken: "token-nuevo-AAAA", appSecret: "secret-nuevo-BBBB" });
  }, T);
});
