/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, any>;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
// borradores por ONG
let tables: Record<string, Row[]> = {};
let deleteCalls: string[] = []; // tenant de cada delete()
let failTenant: string | null = null;
let activeIds: string[] = [];
let listFails = false;
const tenantDbCalls: string[] = [];

// Fake: cada ONG ve solo sus filas, como getTenantDb (que agrega el filtro tenant_id).
function makeDb(tenantId: string) {
  return {
    tenantId,
    from(t: string) {
      if (t !== "asociacion_borradores") throw new Error("tabla inesperada " + t);
      const filters: Array<(r: Row) => boolean> = [];
      let isDelete = false;
      const run = () => {
        if (isDelete && failTenant === tenantId) return { data: null, error: { message: "boom" } };
        const rows = tables[tenantId] ?? [];
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (isDelete) {
          tables[tenantId] = rows.filter((r) => !hit.includes(r));
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        return { data: hit, error: null };
      };
      const b: any = {
        delete: () => ((isDelete = true), deleteCalls.push(tenantId), b),
        not: (c: string, op: string, v: any) => (
          op === "is" && v === null && filters.push((r) => (r[c] ?? null) !== null), b
        ),
        lt: (c: string, v: string) => (filters.push((r) => r[c] != null && r[c] < v), b),
        is: (c: string, v: any) => (filters.push((r) => (r[c] ?? null) === v), b),
        select: () => b,
        then: (ok: any, ko: any) => Promise.resolve(run()).then(ok, ko),
      };
      return b;
    },
  };
}

vi.mock("@/lib/tenant/db", () => ({ getTenantDb: (id: string) => (tenantDbCalls.push(id), makeDb(id)) }));
vi.mock("@/lib/platform/tenants", () => ({
  listActiveTenantIds: async () => {
    if (listFails) throw new Error("boom");
    return activeIds;
  },
}));

// Presupuesto simulado: con `onlyFirst` solo se procesan las primeras ONG y el resto queda en `skipped`.
let onlyFirst: number | null = null;
vi.mock("@/lib/cron/fanout", async (orig) => {
  const real = await orig<typeof import("@/lib/cron/fanout")>();
  return {
    ...real,
    runFanout: async (opts: Parameters<typeof real.runFanout>[0], fn: Parameters<typeof real.runFanout>[1]) => {
      if (onlyFirst === null) return real.runFanout(opts, fn);
      const out = await real.runFanout({ ...opts, tenantIds: opts.tenantIds.slice(0, onlyFirst) }, fn);
      return { results: out.results, skipped: [...out.skipped, ...opts.tenantIds.slice(onlyFirst)] };
    },
  };
});

import { GET } from "./route";

const NOW = new Date("2026-12-01T06:00:00Z");
const iso = (h: number) => new Date(NOW.getTime() + h * 3600_000).toISOString();

function req(auth?: string) {
  return new Request("http://x/api/cron/limpiar-borradores", {
    headers: auth ? { authorization: auth } : {},
  });
}

const seed = () => [
  { id: "used", used_at: iso(-1), expires_at: iso(5), token_hash: "h", created_at: iso(-2), data: { dx: "x" } },
  { id: "expired", used_at: null, expires_at: iso(-1), token_hash: "h", created_at: iso(-10), data: {} },
  { id: "oldtokenless", used_at: null, expires_at: null, token_hash: null, created_at: iso(-49), data: {} },
  { id: "live", used_at: null, expires_at: iso(5), token_hash: "h", created_at: iso(-2), data: {} },
  { id: "freshtokenless", used_at: null, expires_at: null, token_hash: null, created_at: iso(-1), data: {} },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  process.env.CRON_SECRET = "s3cret";
  deleteCalls = [];
  tenantDbCalls.length = 0;
  failTenant = null;
  onlyFirst = null;
  listFails = false;
  activeIds = [A];
  tables = { [A]: seed(), [B]: seed(), [C]: seed() };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/limpiar-borradores: rotación", () => {
  it("con 60 ONG y presupuesto para 30 procesa las otras 30 al día siguiente", async () => {
    activeIds = Array.from({ length: 60 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    onlyFirst = 30;
    const dia1 = new Set<string>();
    await GET(req("Bearer s3cret"));
    for (const id of tenantDbCalls) dia1.add(id);
    expect(dia1.size).toBe(30);
    tenantDbCalls.length = 0;
    vi.setSystemTime(new Date(NOW.getTime() + 24 * 3600_000));
    await GET(req("Bearer s3cret"));
    const dia2 = new Set(tenantDbCalls);
    expect(dia2.size).toBe(30);
    for (const id of dia2) expect(dia1.has(id)).toBe(false); // las otras 30
    expect(new Set([...dia1, ...dia2]).size).toBe(60);
  });
});

describe("GET /api/cron/limpiar-borradores", () => {
  it("sin cabecera -> 401 y no borra", async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(deleteCalls).toEqual([]);
    expect(tenantDbCalls).toEqual([]);
    expect(tables[A]).toHaveLength(5);
  });

  it("secret incorrecto -> 401 sin tocar la base", async () => {
    const res = await GET(req("Bearer nope"));
    expect(res.status).toBe(401);
    expect(deleteCalls).toEqual([]);
    expect(tenantDbCalls).toEqual([]);
  });

  it("CRON_SECRET vacío o ausente -> 401 aun con 'Bearer '", async () => {
    process.env.CRON_SECRET = "";
    expect((await GET(req("Bearer "))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer "))).status).toBe(401);
    expect(deleteCalls).toEqual([]);
    expect(tenantDbCalls).toEqual([]);
    expect(tables[A]).toHaveLength(5);
  });

  it("secret válido borra solo usados, vencidos y sin token viejos", async () => {
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 3, failed: 0, skipped: 0 });
    expect(tables[A].map((r) => r.id).sort()).toEqual(["freshtokenless", "live"]);
  });

  it("recorre solo las ONG activas y cada borrado va por getTenantDb de esa ONG", async () => {
    activeIds = [A, C]; // B está suspendida: no figura en la lista
    const res = await GET(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ deleted: 6, failed: 0, skipped: 0 });
    expect([...new Set(tenantDbCalls)].sort()).toEqual([A, C]);
    expect(new Set(deleteCalls)).toEqual(new Set([A, C]));
    expect(tables[B]).toHaveLength(5); // ONG suspendida: intacta
    expect(tables[A]).toHaveLength(2);
    expect(tables[C]).toHaveLength(2);
  });

  it("una ONG que falla no frena a las otras: se procesan todas y la respuesta marca el error", async () => {
    activeIds = [A, B, C];
    failTenant = A;
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ deleted: 6, failed: 1, skipped: 0 });
    expect(tables[A]).toHaveLength(5);
    expect(tables[B]).toHaveLength(2);
    expect(tables[C]).toHaveLength(2);
    // el log no trae ids de ONG
    expect(JSON.stringify((console.error as any).mock.calls)).not.toContain(A);
  });

  it("incluye skipped: las ONG que no entraron en el presupuesto se cuentan (y quedan sin tocar)", async () => {
    activeIds = [A, B, C];
    onlyFirst = 2;
    const res = await GET(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ deleted: 6, failed: 0, skipped: 1 });
    expect(tables[C]).toHaveLength(5);
  });

  it("si no se puede listar las ONG: 500 sin borrar nada", async () => {
    listFails = true;
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(deleteCalls).toEqual([]);
  });

  it("sin ONG activas: 200 con 0 borrados", async () => {
    activeIds = [];
    const res = await GET(req("Bearer s3cret"));
    expect(await res.json()).toEqual({ deleted: 0, failed: 0, skipped: 0 });
  });
});
