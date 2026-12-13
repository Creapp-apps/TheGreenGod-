import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));

import { DEFAULT_LIMITS } from "./limits";
import { getMcpSettings, setLimits, setMcpEnabled } from "./settings";
import { getActivity, touchActivity } from "./activity";

const T = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
let mem: MemoryDb;
beforeEach(() => {
  mem = memoryDb(T);
  h.mem = mem;
});

describe("actividad del panel", () => {
  test("touchActivity crea y luego actualiza la misma fila de la sesión", async () => {
    await touchActivity({ tenantId: T, userId: U, sessionId: "s1", now: new Date("2026-12-13T12:00:00Z") });
    await touchActivity({ tenantId: T, userId: U, sessionId: "s1", now: new Date("2026-12-13T12:05:00Z") });
    expect(mem.tables.panel_activity).toHaveLength(1);
    expect((await getActivity(T, U, "s1"))?.toISOString()).toBe("2026-12-13T12:05:00.000Z");
  });
  test("getActivity: otra sesión o sin fila → null", async () => {
    await touchActivity({ tenantId: T, userId: U, sessionId: "s1" });
    expect(await getActivity(T, U, "s2")).toBeNull();
  });
});

describe("ajustes MCP", () => {
  test("sin fila: apagado y límites por defecto", async () => {
    expect(await getMcpSettings(T)).toEqual({ enabled: false, orgNoticeVersion: null, limits: DEFAULT_LIMITS });
  });
  test("activar guarda quién, cuándo y la versión del aviso", async () => {
    await setMcpEnabled({ tenantId: T, enabled: true, userId: U, noticeVersion: "n1" });
    const s = await getMcpSettings(T);
    expect(s.enabled).toBe(true);
    expect(s.orgNoticeVersion).toBe("n1");
    expect(mem.tables.mcp_settings[0].enabled_by).toBe(U);
  });
  test("apagar termina las conexiones con motivo «desactivado»", async () => {
    mem.tables.mcp_connections = [{ id: "c1", tenant_id: T, user_id: U, status: "activa", label: "A" }];
    await setMcpEnabled({ tenantId: T, enabled: false, userId: U });
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "revocada", end_reason: "desactivado" });
  });
  test("setLimits fuerza los rangos", async () => {
    const l = await setLimits(T, { sessionIdleMin: 5, connectionIdleMin: 99 });
    expect(l.sessionIdleMin).toBe(10);
    expect(l.connectionIdleMin).toBe(30);
    expect((await getMcpSettings(T)).limits.sessionIdleMin).toBe(10);
  });
});
