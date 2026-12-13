import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown, push: vi.fn() }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));
vi.mock("@/lib/push/send", () => ({ notifyPush: (...a: unknown[]) => h.push(...a) }));

import { detectAnomalies, evaluate, raiseAnomalies } from "./anomalies";

const T = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-14T12:00:00Z");
const rows = (n: number, o: Record<string, unknown> = {}) => Array.from({ length: n }, () => ({ connection_id: "c1", user_id: "u1", tool: "turnos_listar", result: "ok", args_summary: {}, ...o }));
let mem: MemoryDb;
beforeEach(() => {
  mem = memoryDb(T, { profiles: [{ id: "pres", role: "presidente", active: true }] });
  h.mem = mem;
  h.push.mockReset();
});

describe("evaluate: bordes exactos", () => {
  test("200 pedidos no alerta, 201 sí", () => {
    expect(evaluate(rows(200))).toEqual([]);
    expect(evaluate(rows(201))).toEqual([{ connectionId: "c1", userId: "u1", rule: "pedidos", count: 201 }]);
  });
  test("30 lecturas de salud no alerta, 31 sí", () => {
    expect(evaluate(rows(30, { args_summary: { _salud: true } }))).toEqual([]);
    expect(evaluate(rows(31, { args_summary: { _salud: true } })).map((a) => a.rule)).toEqual(["salud"]);
  });
  test("9 denegadas no alerta, 10 sí", () => {
    expect(evaluate(rows(9, { result: "denegado" }))).toEqual([]);
    expect(evaluate(rows(10, { result: "denegado" })).map((a) => a.rule)).toEqual(["denegadas"]);
  });
  test("cada conexión cuenta por separado y las filas del sistema no cuentan", () => {
    expect(evaluate([...rows(150), ...rows(150, { connection_id: "c2" })])).toEqual([]);
    expect(evaluate([...rows(200), ...rows(5, { tool: "alerta_pedidos" }), ...rows(5, { tool: "propuesta_aprobada" })])).toEqual([]);
  });
});

describe("detectAnomalies / raiseAnomalies", () => {
  const seedAudit = (n: number, minAgo = 1) => {
    mem.tables.mcp_audit = rows(n).map((r) => ({ ...r, tenant_id: T, at: new Date(NOW.getTime() - minAgo * 60_000).toISOString() }));
  };
  test("solo mira la ventana de 10 minutos", async () => {
    seedAudit(250, 15);
    expect(await detectAnomalies(T, NOW)).toEqual([]);
    seedAudit(250, 5);
    expect(await detectAnomalies(T, NOW)).toHaveLength(1);
  });
  test("avisa a Presidencia y a la persona, deja constancia en la auditoría y no repite dentro de 30 min", async () => {
    seedAudit(250);
    expect(await raiseAnomalies(T, NOW)).toBe(1);
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push.mock.calls[0][1]).toBe("mcp");
    expect(h.push.mock.calls[0][3]).toEqual({ userIds: ["pres", "u1"] });
    const alerta = mem.tables.mcp_audit.find((a) => a.tool === "alerta_pedidos");
    expect(alerta).toBeTruthy();
    alerta!.at = NOW.toISOString(); // la base real lo fecha con el reloj real; acá el reloj es el de NOW
    expect(await raiseAnomalies(T, new Date(NOW.getTime() + 5 * 60_000))).toBe(0);
    expect(h.push).toHaveBeenCalledTimes(1);
  });
  test("el aviso no lleva datos de la plataforma", async () => {
    seedAudit(250);
    await raiseAnomalies(T, NOW);
    const p = h.push.mock.calls[0][2] as { title: string; body: string };
    expect(`${p.title} ${p.body}`).toMatch(/pedidos/);
    expect(`${p.title} ${p.body}`).not.toMatch(/turnos_listar/);
  });
});
