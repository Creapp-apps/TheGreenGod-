/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, any>;
let table: Row[] = [];
let deleteCalls = 0;

function makeDb() {
  return {
    from(t: string) {
      if (t !== "asociacion_borradores") throw new Error("tabla inesperada " + t);
      const filters: Array<(r: Row) => boolean> = [];
      let isDelete = false;
      const run = () => {
        const hit = table.filter((r) => filters.every((f) => f(r)));
        if (isDelete) {
          table = table.filter((r) => !hit.includes(r));
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        return { data: hit, error: null };
      };
      const b: any = {
        delete: () => ((isDelete = true), deleteCalls++, b),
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

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => makeDb() }));

import { GET } from "./route";

const NOW = new Date("2026-12-01T06:00:00Z");
const iso = (h: number) => new Date(NOW.getTime() + h * 3600_000).toISOString();

function req(auth?: string) {
  return new Request("http://x/api/cron/limpiar-borradores", {
    headers: auth ? { authorization: auth } : {},
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  process.env.CRON_SECRET = "s3cret";
  deleteCalls = 0;
  table = [
    { id: "used", used_at: iso(-1), expires_at: iso(5), token_hash: "h", created_at: iso(-2), data: { dx: "x" } },
    { id: "expired", used_at: null, expires_at: iso(-1), token_hash: "h", created_at: iso(-10), data: {} },
    { id: "oldtokenless", used_at: null, expires_at: null, token_hash: null, created_at: iso(-49), data: {} },
    { id: "live", used_at: null, expires_at: iso(5), token_hash: "h", created_at: iso(-2), data: {} },
    { id: "freshtokenless", used_at: null, expires_at: null, token_hash: null, created_at: iso(-1), data: {} },
  ];
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/limpiar-borradores", () => {
  it("sin cabecera -> 401 y no borra", async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(deleteCalls).toBe(0);
    expect(table).toHaveLength(5);
  });

  it("secret incorrecto -> 401", async () => {
    const res = await GET(req("Bearer nope"));
    expect(res.status).toBe(401);
    expect(deleteCalls).toBe(0);
  });

  it("CRON_SECRET vacío o ausente -> 401 aun con 'Bearer '", async () => {
    process.env.CRON_SECRET = "";
    expect((await GET(req("Bearer "))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer "))).status).toBe(401);
    expect(deleteCalls).toBe(0);
    expect(table).toHaveLength(5);
  });

  it("secret válido borra solo usados, vencidos y sin token viejos", async () => {
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 3 });
    expect(table.map((r) => r.id).sort()).toEqual(["freshtokenless", "live"]);
  });
});
