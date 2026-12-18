import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));

import { checkPanelActivity, closePanelSession } from "./session-guard";

const T = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-13T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
let mem: MemoryDb;
beforeEach(() => {
  mem = memoryDb(T);
  h.mem = mem;
});
const seed = (min: number) => (mem.tables.panel_activity = [{ tenant_id: T, user_id: U, session_id: "s1", last_seen_at: ago(min) }]);
const conn = () => (mem.tables.mcp_connections = [{ id: "c1", tenant_id: T, user_id: U, status: "activa", label: "A", web_session_id: "s1" }]);
const run = (o: Partial<Parameters<typeof checkPanelActivity>[0]> = {}) => checkPanelActivity({ tenantId: T, userId: U, sessionId: "s1", touch: true, now: NOW, ...o });

describe("checkPanelActivity", () => {
  test("sin fila: la crea y no vence (primer ingreso)", async () => {
    expect(await run()).toEqual({ expired: false, sessionIdleMin: 30 });
    expect(mem.tables.panel_activity).toHaveLength(1);
  });
  test("actividad reciente con touch: renueva last_seen_at", async () => {
    seed(10);
    expect((await run()).expired).toBe(false);
    expect(mem.tables.panel_activity[0].last_seen_at).toBe(NOW.toISOString());
  });
  test("sin touch no escribe; dentro de 20 s tampoco", async () => {
    seed(10);
    await run({ touch: false });
    expect(mem.tables.panel_activity[0].last_seen_at).toBe(ago(10));
    mem.tables.panel_activity[0].last_seen_at = new Date(NOW.getTime() - 5_000).toISOString();
    await run();
    expect(mem.tables.panel_activity[0].last_seen_at).toBe(new Date(NOW.getTime() - 5_000).toISOString());
  });
  test("pasado el límite: vence, NO renueva (el latido tardío no revive) y termina las conexiones", async () => {
    seed(31);
    conn();
    expect((await run()).expired).toBe(true);
    expect(mem.tables.panel_activity[0].last_seen_at).toBe(ago(31));
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "vencida", end_reason: "inactividad_web" });
  });
  test("celular: pasado el límite NO vence ni corta las conexiones (mantiene viva la sesión para las notificaciones) y renueva la actividad", async () => {
    seed(300);
    conn();
    expect(await run({ mobile: true })).toEqual({ expired: false, sessionIdleMin: 30 });
    expect(mem.tables.mcp_connections[0].status).toBe("activa");
    expect(mem.tables.panel_activity[0].last_seen_at).toBe(NOW.toISOString());
  });
  test("vencida una sesión: solo se cortan las conexiones atadas a ella", async () => {
    seed(31);
    mem.tables.mcp_connections = [
      { id: "c1", tenant_id: T, user_id: U, status: "activa", label: "A", web_session_id: "s1" },
      { id: "c2", tenant_id: T, user_id: U, status: "activa", label: "B", web_session_id: "otra" },
    ];
    await run();
    expect(mem.tables.mcp_connections.map((c) => c.status)).toEqual(["vencida", "activa"]);
  });
  test("el límite sale de los ajustes de la ONG", async () => {
    mem.tables.mcp_settings = [{ tenant_id: T, enabled: true, session_idle_min: 10, connection_idle_min: 15 }];
    seed(11);
    expect(await run()).toEqual({ expired: true, sessionIdleMin: 10 });
  });
  test("sin id de sesión no se puede seguir: no vence ni escribe", async () => {
    expect((await run({ sessionId: null })).expired).toBe(false);
    expect(mem.tables.panel_activity ?? []).toHaveLength(0);
  });
});

describe("closePanelSession", () => {
  test("termina las conexiones de la persona con el motivo y borra la actividad de la sesión", async () => {
    seed(1);
    conn();
    await closePanelSession({ tenantId: T, userId: U, sessionId: "s1", reason: "cierre_sesion" });
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "revocada", end_reason: "cierre_sesion" });
    expect(mem.tables.panel_activity).toHaveLength(0);
  });
});
