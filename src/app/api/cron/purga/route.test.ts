import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let candidates: string[] = [];
let listFails = false;
let failing = new Set<string>();
const purged: string[] = [];

vi.mock("@/lib/platform/purge", () => ({
  PURGE_MAX_PER_RUN: 3,
  listPurgeableTenantIds: async () => {
    if (listFails) throw new Error("boom");
    return candidates;
  },
  purgeTenant: async (id: string) => {
    if (failing.has(id)) throw new Error(`falló ${id} con datos`);
    purged.push(id);
    return { tables: { messages: 9 }, files: 3, authUsers: 2, domains: 1 };
  },
}));

const raiseAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/alerts", () => ({ raiseAlert: (...a: unknown[]) => raiseAlert(...a) }));

const reportAuthOrphans = vi.fn(async () => 0);
vi.mock("@/lib/platform/orphans", () => ({ reportAuthOrphans: () => reportAuthOrphans() }));

import { GET } from "./route";

const req = (auth?: string) => new Request("http://x/api/cron/purga", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  process.env.CRON_SECRET = "s3cret";
  candidates = [A];
  listFails = false;
  failing = new Set();
  purged.length = 0;
  raiseAlert.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/purga", () => {
  it("401 sin secret, con secret equivocado o sin CRON_SECRET; no purga nada", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req("Bearer nope"))).status).toBe(401);
    process.env.CRON_SECRET = "";
    expect((await GET(req("Bearer "))).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer "))).status).toBe(401);
    expect(purged).toEqual([]);
  });

  it("solo procesa las que devuelve el listado de canceladas vencidas, con tope de 3", async () => {
    candidates = [A, B, C, D];
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(purged.sort()).toEqual([A, B, C]);
    expect(await res.json()).toEqual({ purged: 3, failed: 0, skipped: 0 });
  });

  it("una ONG que falla no frena a la otra; responde 500 con conteos", async () => {
    candidates = [A, B];
    failing = new Set([A]);
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(purged).toEqual([B]);
    expect(await res.json()).toEqual({ purged: 1, failed: 1, skipped: 0 });
  });

  it("cada purga que falla levanta una alerta crítica por ONG y día, sin datos", async () => {
    candidates = [A, B];
    failing = new Set([A]);
    await GET(req("Bearer s3cret"));
    expect(raiseAlert).toHaveBeenCalledTimes(1);
    const arg = raiseAlert.mock.calls[0][0] as { kind: string; severity: string; tenantId: string; dedupeKey: string; meta?: unknown };
    expect(arg).toMatchObject({ kind: "purge.failed", severity: "critical", tenantId: A });
    expect(arg.dedupeKey).toMatch(new RegExp(`^purge:${A}:\\d{4}-\\d{2}-\\d{2}$`));
    expect(arg.meta).toBeUndefined();
  });

  it("la respuesta lleva solo conteos: ni ids ni textos de error", async () => {
    candidates = [A, B];
    failing = new Set([A]);
    const text = await (await GET(req("Bearer s3cret"))).text();
    expect(text).not.toContain(A);
    expect(text).not.toContain(B);
    expect(text).not.toContain("falló");
    expect(JSON.parse(text)).toEqual({ purged: 1, failed: 1, skipped: 0 });
  });

  it("sin candidatas responde 200 con ceros; si falla el listado, 500", async () => {
    candidates = [];
    const ok = await GET(req("Bearer s3cret"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ purged: 0, failed: 0, skipped: 0 });
    listFails = true;
    expect((await GET(req("Bearer s3cret"))).status).toBe(500);
  });
});
