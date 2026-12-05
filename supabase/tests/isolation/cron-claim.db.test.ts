import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANTS } from "./fixtures";
import { localEnv } from "./rest";

vi.mock("server-only", () => ({}));

// Fase 5 / Task 8: el reclamo por UPDATE condicional del cron de inactividad contra la base real (tenant_service + RLS).
// Se corre la ruta real; solo el envío, el registro y la lista de ONG son dobles.

const T = 240_000;
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const sendMessage = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ active: [] as string[] }));
vi.mock("@/lib/meta/send-for-tenant", () => ({ sendMessageForTenant: sendMessage }));
vi.mock("@/lib/meta/inbox", () => ({ recordOutbound: vi.fn(async () => {}) }));
vi.mock("@/lib/integrations/service", () => ({
  listActiveMetaTenants: async () => state.active.map((tenantId) => ({ tenantId, publicIdentifiers: {} })),
  markInactivityRun: async () => {},
}));

let db: Client;
let GET: typeof import("@/app/api/cron/inactividad/route").GET;

const run = () => GET(new Request("http://x/api/cron/inactividad", { headers: { authorization: "Bearer s3cret" } }));

async function seed(tenantId: string, n: number, prefix: string) {
  for (let i = 0; i < n; i++) {
    await db.query(
      `insert into public.conversations (tenant_id, channel, external_id, bot_active, handled_by, bot_state, bot_waiting_since, last_inbound_at)
       values ($1, 'whatsapp', $2, true, 'bot', '{"state":"t_dia","retries":0,"consent":true,"answers":{}}',
               now() - interval '31 minutes', now() - interval '31 minutes')`,
      [tenantId, `${prefix}${i}`],
    );
  }
}
const nudgedCount = async (tenantId: string) =>
  Number((await db.query("select count(*) from public.conversations where tenant_id = $1 and bot_nudged_at is not null", [tenantId])).rows[0].count);

beforeAll(async () => {
  const env = localEnv();
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.API_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.ANON_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SERVICE_ROLE_KEY;
  process.env.SUPABASE_JWT_SECRET = env.JWT_SECRET;
  process.env.TENANT_DB_MODE = process.env.TENANT_DB_MODE === "filter" ? "filter" : "jwt";
  process.env.CRON_SECRET = "s3cret";
  await seedTenants();
  db = await getDb();
  ({ GET } = await import("@/app/api/cron/inactividad/route"));
}, T);

beforeEach(async () => {
  await db.query("delete from public.conversations where tenant_id = any($1::uuid[])", [[A, B]]);
  sendMessage.mockReset().mockResolvedValue({ ok: true, messageId: "w1" });
});

afterAll(async () => {
  await db?.query("delete from public.conversations where tenant_id = any($1::uuid[])", [[A, B]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("cron inactividad: reclamo contra la base real", () => {
  test("dos ejecuciones concurrentes reclaman cada conversación una sola vez", async () => {
    await seed(A, 5, "5491100");
    state.active = [A];
    const [r1, r2] = await Promise.all([run(), run()]);
    const total = (await r1.json()).nudged + (await r2.json()).nudged;
    expect(total).toBe(5);
    expect(sendMessage).toHaveBeenCalledTimes(5);
    expect(await nudgedCount(A)).toBe(5);
  }, T);

  test("el reclamo de A no toca las conversaciones de B", async () => {
    await seed(A, 2, "5491101");
    await seed(B, 2, "5491102");
    state.active = [A]; // B no está en la lista (suspendida o sin Meta)
    await run();
    expect(await nudgedCount(A)).toBe(2);
    expect(await nudgedCount(B)).toBe(0);
    expect(sendMessage.mock.calls.every(([id]) => id === A)).toBe(true);
  }, T);
});
