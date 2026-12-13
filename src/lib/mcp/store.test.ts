import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));

import { authorizeConnection, createPendingConnection, endConnection, endTenantConnections, endUserConnections, findConnectionByToken, listAudit, listConnections, recordAudit, summarizeArgs, touchConnection } from "./store";
import { hashToken } from "./token";

const T = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const V = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-12-13T12:00:00Z");
let mem: MemoryDb;
beforeEach(() => {
  mem = memoryDb(T);
  h.mem = mem;
});
const auth = (id: string, userId = U, now = NOW) =>
  authorizeConnection({ tenantId: T, userId, id, consentVersion: "v1", ip: "1.1.1.1", userAgent: "UA", webSessionId: "s1", now });

describe("conexiones", () => {
  test("createPendingConnection guarda solo el hash: el token no aparece en ninguna fila", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: NOW });
    expect(c.token).toMatch(/^tgg_mcp_/);
    expect(JSON.stringify(mem.tables.mcp_connections)).not.toContain(c.token);
    expect(mem.tables.mcp_connections[0].token_hash).toBe(hashToken(c.token));
    expect(c.pendingExpiresAt).toBe("2026-12-13T12:10:00.000Z");
  });
  test("findConnectionByToken resuelve por hash", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: NOW });
    expect((await findConnectionByToken(T, c.token))?.id).toBe(c.id);
    expect(await findConnectionByToken(T, c.token + "x")).toBeNull();
  });
  test("authorizeConnection: ok, y guarda consentimiento, IP, navegador y sesión", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: NOW });
    expect(await auth(c.id)).toBe("ok");
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "activa", consent_version: "v1", auth_ip: "1.1.1.1", auth_user_agent: "UA", web_session_id: "s1", authorized_at: NOW.toISOString() });
  });
  test("authorizeConnection: otra persona → no_encontrada; doble → ya_autorizada; pendiente vencida → vencida", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: NOW });
    expect(await auth(c.id, V)).toBe("no_encontrada");
    expect(await auth(c.id, U, new Date(NOW.getTime() + 11 * 60_000))).toBe("vencida");
    const d = await createPendingConnection({ tenantId: T, userId: U, label: "Codex", now: NOW });
    expect(await auth(d.id)).toBe("ok");
    expect(await auth(d.id)).toBe("ya_autorizada");
  });
  test("endConnection no pisa el motivo de una ya terminada", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: NOW });
    await auth(c.id);
    await endConnection({ tenantId: T, id: c.id, reason: "manual", endedBy: U });
    await endConnection({ tenantId: T, id: c.id, reason: "inactividad_mcp", endedBy: null });
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "revocada", end_reason: "manual", ended_by: U });
  });
  test("inactividad y vida máxima dejan la conexión «vencida»", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "Claude", now: NOW });
    await auth(c.id);
    await endConnection({ tenantId: T, id: c.id, reason: "inactividad_web", endedBy: null });
    expect(mem.tables.mcp_connections[0]).toMatchObject({ status: "vencida", end_reason: "inactividad_web" });
  });
  test("endUserConnections solo toca las de esa persona; endTenantConnections todas", async () => {
    const a = await createPendingConnection({ tenantId: T, userId: U, label: "A", now: NOW });
    const b = await createPendingConnection({ tenantId: T, userId: V, label: "B", now: NOW });
    await auth(a.id);
    await auth(b.id, V);
    expect(await endUserConnections(T, U, "cierre_sesion")).toBe(1);
    const st = Object.fromEntries(mem.tables.mcp_connections.map((r) => [r.label, r.status]));
    expect(st).toEqual({ A: "revocada", B: "activa" });
    expect(await endTenantConnections(T, "desactivado", U)).toBe(1);
  });
  test("touchConnection suma pedidos y guarda último uso", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "A", now: NOW });
    await auth(c.id);
    await touchConnection({ tenantId: T, id: c.id, ip: "2.2.2.2", client: "claude-code", now: NOW });
    await touchConnection({ tenantId: T, id: c.id, ip: "2.2.2.2", client: "claude-code", now: NOW });
    expect(mem.tables.mcp_connections[0]).toMatchObject({ request_count: 2, last_used_ip: "2.2.2.2", last_client: "claude-code" });
  });
  test("listConnections filtra por persona", async () => {
    await createPendingConnection({ tenantId: T, userId: U, label: "A", now: NOW });
    await createPendingConnection({ tenantId: T, userId: V, label: "B", now: NOW });
    expect(await listConnections(T)).toHaveLength(2);
    expect(await listConnections(T, { userId: V })).toHaveLength(1);
  });
});

describe("auditoría", () => {
  test("recordAudit y listAudit con filtros", async () => {
    const base = { tenantId: T, connectionId: "c1", userId: U, argsSummary: {}, rowCount: 1, durationMs: 5, ip: null };
    await recordAudit({ ...base, tool: "turnos_listar", result: "ok" });
    await recordAudit({ ...base, tool: "clinica_admision", result: "denegado" });
    expect(await listAudit(T, {})).toHaveLength(2);
    expect((await listAudit(T, { tool: "clinica_admision" }))[0].result).toBe("denegado");
    expect(await listAudit(T, { result: "ok" })).toHaveLength(1);
  });
  test("authorizeConnection: si la revocan justo en el medio no devuelve éxito", async () => {
    const c = await createPendingConnection({ tenantId: T, userId: U, label: "x", now: NOW });
    const orig = mem.db.from.bind(mem.db);
    let first = true;
    (mem.db as { from: unknown }).from = (t: string) => {
      const q = orig(t as never) as { update: (...a: unknown[]) => unknown };
      if (t === "mcp_connections" && first) {
        const upd = q.update.bind(q);
        q.update = (...a: unknown[]) => {
          if (first && (a[0] as { status?: string })?.status === "activa") {
            first = false;
            const row = mem.tables.mcp_connections.find((r) => r.id === c.id)!;
            row.status = "revocada"; // la revocan antes de que corra el update condicionado
          }
          return upd(...a);
        };
      }
      return q;
    };
    expect(await auth(c.id)).toBe("vencida");
  });
  test("summarizeArgs redacta datos sensibles y recorta", () => {
    const s = summarizeArgs({ dni: "123", diagnostico: "x", q: "x".repeat(200), n: 5 });
    expect(s.dni).toBe("[omitido]");
    expect(s.diagnostico).toBe("[omitido]");
    expect(s.q).toBe("[texto, 200 car.]");
    expect(summarizeArgs({ q: "Juan Pérez", estado: "aprobado", desde: "2026-12-01", id: "11111111-1111-4111-8111-111111111111" })).toEqual({ q: "[texto, 10 car.]", estado: "aprobado", desde: "2026-12-01", id: "11111111-1111-4111-8111-111111111111" });
    expect(s.n).toBe(5);
    expect(summarizeArgs(null)).toEqual({});
  });
});
