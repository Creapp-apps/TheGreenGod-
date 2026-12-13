import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));

import { sweepTenant } from "./sweep";

const T = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-13T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
let mem: MemoryDb;
const conn = (o: Record<string, unknown>) => ({ tenant_id: T, id: "c", user_id: "u", label: "x", status: "activa", created_at: ago(60), pending_expires_at: ago(50), authorized_at: ago(60), web_session_id: "s1", last_used_at: ago(1), ...o });

beforeEach(() => {
  mem = memoryDb(T, { mcp_settings: [{ enabled: true, session_idle_min: 30, connection_idle_min: 15 }], panel_activity: [{ user_id: "u", session_id: "s1", last_seen_at: ago(1) }] });
  h.mem = mem;
});

describe("sweepTenant", () => {
  test("cierra las vencidas por motivo y deja las vigentes", async () => {
    mem.tables.mcp_connections = [
      conn({ id: "ok" }),
      conn({ id: "idle-mcp", last_used_at: ago(20) }),
      conn({ id: "sin-web", web_session_id: "s-otra" }),
      conn({ id: "vieja", authorized_at: ago(600), created_at: ago(600) }),
      conn({ id: "pend-vencida", status: "pendiente", authorized_at: null, web_session_id: null, pending_expires_at: ago(1) }),
      conn({ id: "pend-vigente", status: "pendiente", authorized_at: null, web_session_id: null, pending_expires_at: new Date(NOW.getTime() + 60_000).toISOString() }),
    ];
    const r = await sweepTenant(T, NOW);
    const st = (id: string) => mem.tables.mcp_connections.find((c) => c.id === id);
    expect(st("ok")?.status).toBe("activa");
    expect(st("pend-vigente")?.status).toBe("pendiente");
    expect(st("idle-mcp")).toMatchObject({ status: "vencida", end_reason: "inactividad_mcp" });
    expect(st("sin-web")).toMatchObject({ status: "vencida", end_reason: "inactividad_web" });
    expect(st("vieja")).toMatchObject({ status: "vencida", end_reason: "vida_maxima" });
    expect(st("pend-vencida")?.status).toBe("vencida");
    expect(r.ended).toBe(4);
  });
  test("con el MCP apagado termina todo lo vivo", async () => {
    mem.tables.mcp_settings = [{ tenant_id: T, enabled: false, session_idle_min: 30, connection_idle_min: 15 }];
    mem.tables.mcp_connections = [conn({ id: "a" })];
    const r = await sweepTenant(T, NOW);
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "revocada", end_reason: "desactivado" });
    expect(r.ended).toBe(1);
  });
  test("borra la actividad de panel de hace más de 30 días", async () => {
    mem.tables.panel_activity.push({ tenant_id: T, user_id: "u", session_id: "vieja", last_seen_at: ago(60 * 24 * 40) });
    await sweepTenant(T, NOW);
    expect(mem.tables.panel_activity.map((a) => a.session_id)).toEqual(["s1"]);
  });
});
