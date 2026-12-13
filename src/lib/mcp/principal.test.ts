import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));

import { authenticate } from "./principal";
import { authorizeConnection, createPendingConnection } from "./store";

const T = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-13T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
let mem: MemoryDb;

async function connect(opts: { activate?: boolean; enabled?: boolean; webSeen?: number | null; role?: string; active?: boolean; profile?: boolean } = {}) {
  const { activate = true, enabled = true, webSeen = 1, role = "presidente", active = true, profile = true } = opts;
  mem.tables.mcp_settings = [{ tenant_id: T, enabled, session_idle_min: 30, connection_idle_min: 15 }];
  if (profile) mem.tables.profiles = [{ id: U, tenant_id: T, role, full_name: "Ana", doctor_id: null, active }];
  const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: new Date(NOW.getTime() - 60_000) });
  if (activate) await authorizeConnection({ tenantId: T, userId: U, id: c.id, consentVersion: "v1", ip: null, userAgent: null, webSessionId: "s1", now: new Date(NOW.getTime() - 60_000) });
  if (webSeen !== null) mem.tables.panel_activity = [{ tenant_id: T, user_id: U, session_id: "s1", last_seen_at: ago(webSeen) }];
  return c;
}
const call = (token: string | null) => authenticate({ tenantId: T, authorization: token === null ? null : `Bearer ${token}`, now: NOW });
beforeEach(() => {
  mem = memoryDb(T);
  h.mem = mem;
});

describe("authenticate", () => {
  test("sin cabecera, mal formado o desconocido: 401 idéntico (no revela si la conexión existe)", async () => {
    const c = await connect();
    const a = await authenticate({ tenantId: T, authorization: null, now: NOW });
    const b = await authenticate({ tenantId: T, authorization: "Bearer basura", now: NOW });
    const d = await call(c.token.slice(0, -1) + (c.token.endsWith("A") ? "B" : "A"));
    expect(a).toEqual({ ok: false, status: 401, code: "no_autorizado" });
    expect(b).toEqual(a);
    expect(d).toEqual(a);
  });
  test("conexión activa y vigente → principal con el perfil de la persona", async () => {
    const c = await connect();
    const r = await call(c.token);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.principal).toMatchObject({ tenantId: T, connectionId: c.id, profile: { id: U, role: "presidente", tenantId: T } });
  });
  test("no prolonga la sesión web: panel_activity queda igual", async () => {
    const c = await connect({ webSeen: 5 });
    await call(c.token);
    expect(mem.tables.panel_activity[0].last_seen_at).toBe(ago(5));
  });
  test("pendiente → 403 pendiente, con la conexión para armar el enlace", async () => {
    const c = await connect({ activate: false });
    const r = await call(c.token);
    expect(r).toMatchObject({ ok: false, status: 403, code: "pendiente", connection: { id: c.id } });
  });
  test("pendiente pasada de vencimiento → 401 vencida", async () => {
    const c = await connect({ activate: false });
    const r = await authenticate({ tenantId: T, authorization: `Bearer ${c.token}`, now: new Date(NOW.getTime() + 20 * 60_000) });
    expect(r).toMatchObject({ ok: false, status: 401, code: "vencida" });
  });
  test.each([
    ["inactividad_web", { webSeen: 31 }],
    ["inactividad_web", { webSeen: null }],
  ] as const)("sesión web vencida (%s) → 401 vencida y la conexión queda terminada", async (reason, o) => {
    const c = await connect(o);
    expect(await call(c.token)).toMatchObject({ ok: false, status: 401, code: "vencida" });
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "vencida", end_reason: reason });
  });
  test("conexión sin pedidos hace más de 15 min → inactividad_mcp", async () => {
    const c = await connect();
    mem.tables.mcp_connections[0].last_used_at = ago(16);
    expect(await call(c.token)).toMatchObject({ ok: false, code: "vencida" });
    expect(mem.tables.mcp_connections[0].end_reason).toBe("inactividad_mcp");
  });
  test("más de 8 h → vida_maxima", async () => {
    const c = await connect();
    mem.tables.mcp_connections[0].authorized_at = ago(481);
    expect(await call(c.token)).toMatchObject({ ok: false, code: "vencida" });
    expect(mem.tables.mcp_connections[0].end_reason).toBe("vida_maxima");
  });
  test("una conexión ya revocada nunca revive", async () => {
    const c = await connect();
    mem.tables.mcp_connections[0].status = "revocada";
    expect(await call(c.token)).toMatchObject({ ok: false, status: 401, code: "vencida" });
  });
  test("MCP apagado en la ONG → 403 desactivado", async () => {
    const c = await connect({ enabled: false });
    expect(await call(c.token)).toMatchObject({ ok: false, status: 403, code: "desactivado" });
  });
  test("perfil inactivo, de paciente o inexistente → 403 cuenta_inactiva", async () => {
    for (const o of [{ active: false }, { role: "paciente" }, { profile: false }]) {
      mem = memoryDb(T);
      h.mem = mem;
      const c = await connect(o);
      expect(await call(c.token)).toMatchObject({ ok: false, status: 403, code: "cuenta_inactiva" });
      // la conexión no queda «activa»: termina y se ve el motivo
      expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "revocada", end_reason: "desactivado" });
    }
  });
});
