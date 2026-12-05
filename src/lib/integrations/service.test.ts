import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;
let readGate: Promise<void> | null = null;
const store: { tenant_integrations: Row[]; tenants: Row[] } = { tenant_integrations: [], tenants: [] };
let seq = 0;

// Cliente de plataforma falso: solo las cadenas que usa service.ts (select/eq/maybeSingle/single, upsert, update).
function table(name: keyof typeof store) {
  return {
    select() {
      const filters: [string, unknown][] = [];
      const q = {
        eq(c: string, v: unknown) { filters.push([c, v]); return q; },
        maybeSingle: async () => {
          const data = structuredClone(store[name].find((r) => filters.every(([c, v]) => r[c] === v)) ?? null);
          if (name === "tenant_integrations" && readGate) await readGate; // lectura en vuelo con el valor ya leído
          return { data, error: null };
        },
      };
      return q;
    },
    upsert(payload: Row) {
      return {
        select: () => ({
          single: async () => {
            let r = store.tenant_integrations.find((x) => x.tenant_id === payload.tenant_id && x.provider === payload.provider);
            if (!r) {
              r = { id: `i${++seq}`, webhook_key: `wk${seq}`, last_ok_at: null, last_error_at: null, last_polled_at: null, secrets_encrypted: null, key_version: null };
              store.tenant_integrations.push(r);
            }
            Object.assign(r, payload);
            return { data: { ...r }, error: null };
          },
        }),
      };
    },
    update(patch: Row) {
      const filters: [string, unknown][] = [];
      const q: { eq: (c: string, v: unknown) => typeof q; then: (f: (v: unknown) => unknown) => unknown } = {
        eq(c, v) { filters.push([c, v]); return q; },
        then: (f) => {
          for (const r of store.tenant_integrations) if (filters.every(([c, v]) => r[c] === v)) Object.assign(r, patch);
          return Promise.resolve({ error: null }).then(f);
        },
      };
      return q;
    },
  };
}
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({ from: (n: keyof typeof store) => table(n) }) }));

const raiseTenantAlert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/alerts", () => ({ raiseTenantAlert }));

import { markIntegrationOk, disconnectIntegration, findByWebhookKey, getIntegration, getIntegrationSecrets, getPublicChatNumber, invalidateIntegrationCache, saveIntegration } from "./service";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FULL = { appSecret: "app-secret-1234", verifyToken: "verify-5678", graphToken: "graph-token-ABCD" };

beforeEach(() => {
  store.tenant_integrations = [];
  store.tenants = [{ id: A, status: "active" }];
  invalidateIntegrationCache();
  vi.stubEnv("INTEGRATIONS_KEK_1", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "1");
});

describe("servicio de integraciones", () => {
  test("saveIntegration con secreto vacío conserva el guardado", async () => {
    await saveIntegration(A, "meta", { publicIdentifiers: { phone_number_id: "1" }, secrets: FULL });
    await saveIntegration(A, "meta", { publicIdentifiers: { phone_number_id: "1" }, secrets: { appSecret: "", graphToken: "nuevo-token-WXYZ" } });
    const got = await getIntegrationSecrets(A, "meta");
    expect(got?.secrets).toEqual({ ...FULL, graphToken: "nuevo-token-WXYZ" });
    expect(got?.row.status).toBe("connected");
  });

  test("saveIntegration incompleta deja status disconnected", async () => {
    const row = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { appSecret: "solo-uno" } });
    expect(row.status).toBe("disconnected");
    expect(row.hasSecrets).toBe(true);
  });

  test("secretHints solo trae los últimos 4", async () => {
    const row = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    expect(row.secretHints).toEqual({ appSecret: "1234", verifyToken: "••••", graphToken: "ABCD" });
    expect(JSON.stringify(row)).not.toContain("app-secret");
  });

  test("el caché se invalida al guardar", async () => {
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    expect((await getIntegrationSecrets(A, "meta"))?.secrets.graphToken).toBe(FULL.graphToken);
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { graphToken: "otro-token-9999" } });
    expect((await getIntegrationSecrets(A, "meta"))?.secrets.graphToken).toBe("otro-token-9999");
  });

  test("disconnectIntegration borra los secretos y conserva la webhook_key", async () => {
    const saved = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    await disconnectIntegration(A, "meta");
    const row = await getIntegration(A, "meta");
    expect(row).toMatchObject({ status: "disconnected", hasSecrets: false, webhookKey: saved.webhookKey });
    expect((await getIntegrationSecrets(A, "meta"))?.secrets).toEqual({});
  });

  test("findByWebhookKey devuelve la integración conectada", async () => {
    const saved = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    expect((await findByWebhookKey(saved.webhookKey))?.row.tenantId).toBe(A);
    expect(await findByWebhookKey("inexistente")).toBeNull();
  });

  test("findByWebhookKey devuelve null para ONG suspendida", async () => {
    const saved = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    store.tenants[0].status = "suspended";
    expect(await findByWebhookKey(saved.webhookKey)).toBeNull();
  });

  test("findByWebhookKey devuelve null si la integración no está conectada", async () => {
    const saved = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { appSecret: "x" } });
    expect(await findByWebhookKey(saved.webhookKey)).toBeNull();
  });

  const corrupt = () => { store.tenant_integrations[0].secrets_encrypted = "\\x" + "ab".repeat(40); };

  test("findByWebhookKey con credenciales ilegibles: null y alerta crítica integration_unreadable de esa ONG (sin secretos)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const saved = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    corrupt();
    expect(await findByWebhookKey(saved.webhookKey)).toBeNull();
    expect(raiseTenantAlert).toHaveBeenCalledWith({ kind: "integration_unreadable", severity: "critical", tenantId: A });
  });

  test("getIntegration con ciphertext ilegible devuelve status error sin lanzar; getIntegrationSecrets sí lanza", async () => {
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    corrupt();
    invalidateIntegrationCache();
    expect(await getIntegration(A, "meta")).toMatchObject({ status: "error", hasSecrets: true, secretHints: {} });
    await expect(getIntegrationSecrets(A, "meta")).rejects.toThrow();
  });

  test("saveIntegration con ciphertext ilegible: completa reemplaza, incompleta da error es-AR", async () => {
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    corrupt();
    await expect(saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { graphToken: "x" } })).rejects.toThrow(/Cargá todas/);
    const row = await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    expect(row.status).toBe("connected");
    expect((await getIntegrationSecrets(A, "meta"))?.secrets).toEqual(FULL);
  });

  test("una lectura en vuelo no repuebla el caché con el valor viejo tras guardar", async () => {
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    invalidateIntegrationCache();
    let release!: () => void;
    readGate = new Promise<void>((r) => (release = r));
    const inFlight = getIntegrationSecrets(A, "meta"); // leyó el valor viejo
    await Promise.resolve();
    readGate = null;
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: { graphToken: "nuevo-token-9999" } });
    release();
    expect((await inFlight)?.secrets.graphToken).toBe(FULL.graphToken);
    expect((await getIntegrationSecrets(A, "meta"))?.secrets.graphToken).toBe("nuevo-token-9999");
  });

  test("markIntegrationOk no invalida el caché; el caché devuelve copias", async () => {
    await saveIntegration(A, "meta", { publicIdentifiers: {}, secrets: FULL });
    const first = await getIntegrationSecrets(A, "meta");
    first!.secrets.graphToken = "mutado";
    store.tenant_integrations[0].status = "disconnected";
    await markIntegrationOk(A, "meta");
    const second = await getIntegrationSecrets(A, "meta");
    expect(second?.secrets.graphToken).toBe(FULL.graphToken);
    expect(second?.row.status).toBe("connected"); // sigue del caché
  });

  test("getPublicChatNumber devuelve el de la ONG y null sin integración", async () => {
    expect(await getPublicChatNumber(A)).toBeNull();
    await saveIntegration(A, "meta", { publicIdentifiers: { chat_number: "5491155551234" }, secrets: FULL });
    expect(await getPublicChatNumber(A)).toBe("5491155551234");
    expect(await getPublicChatNumber("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")).toBeNull();
  });
});
