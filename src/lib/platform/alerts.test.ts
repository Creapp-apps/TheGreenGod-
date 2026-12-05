import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = { id: number; tenant_id: string | null; kind: string; severity: string; dedupe_key: string | null; count: number; last_at: string; resolved_at: string | null; meta: unknown };
let rows: Row[] = [];
let nextId = 1;

/** Fake en memoria de platform_alerts: solo las cadenas que usa alerts.ts. */
function builder() {
  const st: { op: "select" | "insert" | "update"; filters: Array<(r: Row) => boolean>; payload: Record<string, unknown> | null; single: boolean } = {
    op: "select",
    filters: [],
    payload: null,
    single: false,
  };
  const run = () => {
    if (st.op === "insert") {
      const p = st.payload as Partial<Row>;
      if (p.dedupe_key && rows.some((r) => r.dedupe_key === p.dedupe_key && r.resolved_at === null)) return { data: null, error: { code: "23505", message: "dup" } };
      const row: Row = { id: nextId++, tenant_id: null, dedupe_key: null, count: 1, last_at: "now", resolved_at: null, meta: {}, kind: "", severity: "info", ...p };
      rows.push(row);
      return { data: [row], error: null };
    }
    const hit = rows.filter((r) => st.filters.every((f) => f(r)));
    if (st.op === "update") for (const r of hit) Object.assign(r, st.payload);
    return { data: st.single ? (hit[0] ?? null) : hit, error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    insert: (p: Record<string, unknown>) => ((st.op = "insert"), (st.payload = p), b),
    update: (p: Record<string, unknown>) => ((st.op = "update"), (st.payload = p), b),
    eq: (c: string, v: unknown) => (st.filters.push((r) => (r as Record<string, unknown>)[c] === v), b),
    is: (c: string, v: unknown) => (st.filters.push((r) => (r as Record<string, unknown>)[c] === v), b),
    order: () => b,
    limit: () => b,
    maybeSingle: () => ((st.single = true), Promise.resolve(run())),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}
/** Fake de la RPC raise_platform_alert (0049): abre o suma a la abierta con la misma clave, en una sola operación. */
function rpc(name: string, a: { p_kind: string; p_severity: string; p_tenant: string | null; p_dedupe: string; p_meta: unknown }) {
  if (name !== "raise_platform_alert") return Promise.resolve({ data: null, error: { code: "42883" } });
  const open = rows.find((r) => r.dedupe_key === a.p_dedupe && r.resolved_at === null);
  if (open) {
    open.count += 1;
    if (a.p_severity === "critical") open.severity = "critical";
  } else {
    rows.push({ id: nextId++, tenant_id: a.p_tenant, kind: a.p_kind, severity: a.p_severity, dedupe_key: a.p_dedupe, count: 1, last_at: "now", resolved_at: null, meta: a.p_meta });
  }
  return Promise.resolve({ data: null, error: null });
}
const rpcSpy = vi.fn(rpc);
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({ from: () => builder(), rpc: rpcSpy }) }));
const recordAudit = vi.fn(async () => {});
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => (recordAudit as (...x: unknown[]) => Promise<void>)(...a) }));

import { alertDay, listAlerts, raiseAlert, raiseTenantAlert, resetRaisedAlerts, resolveAlert } from "./alerts";

const actor = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
beforeEach(() => {
  rows = [];
  nextId = 1;
  rpcSpy.mockReset().mockImplementation(rpc);
  recordAudit.mockClear();
  resetRaisedAlerts();
});

describe("raiseAlert", () => {
  test("dos alertas con el mismo dedupeKey suman count", async () => {
    await raiseAlert({ kind: "usage.limit", severity: "warning", dedupeKey: "usage:t1:messages_out" });
    await raiseAlert({ kind: "usage.limit", severity: "warning", dedupeKey: "usage:t1:messages_out" });
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(2);
  });
  test("dedupeKey distinta: filas distintas", async () => {
    await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1" });
    await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k2" });
    expect(rows).toHaveLength(2);
  });
  test("resolver abre una nueva en la siguiente", async () => {
    await raiseAlert({ kind: "a", severity: "critical", dedupeKey: "k1" });
    await resolveAlert(rows[0].id, actor);
    expect(rows[0].resolved_at).not.toBeNull();
    await raiseAlert({ kind: "a", severity: "critical", dedupeKey: "k1" });
    expect(rows).toHaveLength(2);
    expect(rows[1].count).toBe(1);
    expect(rows[1].resolved_at).toBeNull();
  });
  test("resolver audita sin PII", async () => {
    await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1" });
    await resolveAlert(rows[0].id, actor);
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ actor, action: "alert.resolve" }));
  });
  test("usa la RPC y 20 llamadas simultáneas dejan count 20", async () => {
    await Promise.all(Array.from({ length: 20 }, () => raiseAlert({ kind: "a", severity: "warning", dedupeKey: "k1" })));
    expect(rpcSpy).toHaveBeenCalledTimes(20);
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(20);
  });
  test("un error de la RPC falla con alert_failed", async () => {
    rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "XX000" } });
    await expect(raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1" })).rejects.toThrow("alert_failed");
  });
  test("rechaza un reason con PII sin devolver el valor", async () => {
    const e = await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1", reason: "ana@example.com" }).catch((x: Error) => x);
    expect((e as Error).message).toBe("alert_reason_pii");
    expect(rpcSpy).not.toHaveBeenCalled();
  });
  test("rechaza meta con un email", async () => {
    await expect(raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1", meta: { quien: "ana@example.com" } })).rejects.toThrow("alert_meta_pii");
    expect(rows).toHaveLength(0);
  });
});

describe("resolveAlert exige la capacidad", () => {
  test("support y readonly no resuelven ni auditan", async () => {
    await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1" });
    for (const role of ["support", "readonly"] as const) await expect(resolveAlert(rows[0].id, { ...actor, role })).rejects.toThrow("forbidden");
    expect(rows[0].resolved_at).toBeNull();
    expect(recordAudit).not.toHaveBeenCalled();
  });
});

describe("listAlerts", () => {
  test("filtra abiertas", async () => {
    await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k1" });
    await raiseAlert({ kind: "a", severity: "info", dedupeKey: "k2" });
    await resolveAlert(rows[0].id, actor);
    expect((await listAlerts({ open: true })).map((a) => a.dedupeKey)).toEqual(["k2"]);
  });
});

describe("raiseTenantAlert (desde el camino principal)", () => {
  const T1 = "11111111-1111-4111-8111-111111111111";
  const T2 = "22222222-2222-4222-8222-222222222222";

  test("dedupeKey = tipo:ONG:día[:alcance]; diez eventos el mismo día crean una sola alerta", async () => {
    for (let i = 0; i < 10; i++) await raiseTenantAlert({ kind: "usage_soft_limit", severity: "warning", tenantId: T1, scope: "messages_out", meta: { metric: "messages_out" } });
    expect(rows).toHaveLength(1);
    expect(rows[0].dedupe_key).toBe(`usage_soft_limit:${T1}:${alertDay()}:messages_out`);
    expect(rows[0].tenant_id).toBe(T1);
  });

  test("resolver una alerta limpia el memo y la siguiente reabre; sin resolver, el memo evita la RPC", async () => {
    const a = { kind: "integration_unreadable", severity: "critical" as const, tenantId: T1 };
    await raiseTenantAlert(a);
    await raiseTenantAlert(a);
    expect(rpcSpy).toHaveBeenCalledTimes(1); // memo
    await resolveAlert(rows[0].id, { id: "11111111-1111-4111-8111-111111111111", role: "owner" });
    await raiseTenantAlert(a);
    expect(rpcSpy).toHaveBeenCalledTimes(2);
    expect(rows.filter((r) => !r.resolved_at)).toHaveLength(1);
  });

  test("si la RPC falla no se memoiza: el siguiente evento reintenta", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcSpy.mockResolvedValueOnce({ data: null, error: { code: "XX000" } });
    const a = { kind: "k", severity: "warning" as const, tenantId: T1 };
    await raiseTenantAlert(a);
    await raiseTenantAlert(a);
    expect(rpcSpy).toHaveBeenCalledTimes(2);
    expect(rows).toHaveLength(1);
    err.mockRestore();
  });

  test("el memo vence al minuto", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const a = { kind: "k", severity: "warning" as const, tenantId: T1 };
      await raiseTenantAlert(a);
      vi.setSystemTime(Date.now() + 61_000);
      await raiseTenantAlert(a);
      expect(rpcSpy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test("otra ONG, otro alcance u otro tipo: alerta distinta", async () => {
    await raiseTenantAlert({ kind: "usage_soft_limit", severity: "warning", tenantId: T1, scope: "messages_out" });
    await raiseTenantAlert({ kind: "usage_soft_limit", severity: "warning", tenantId: T2, scope: "messages_out" });
    await raiseTenantAlert({ kind: "usage_soft_limit", severity: "warning", tenantId: T1, scope: "nlu_calls" });
    await raiseTenantAlert({ kind: "usage_hard_limit", severity: "critical", tenantId: T1, scope: "messages_out" });
    expect(rows).toHaveLength(4);
  });

  test("nunca lanza: meta con datos personales o base caída solo se registran, sin secretos", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(raiseTenantAlert({ kind: "x", severity: "info", tenantId: T1, meta: { contacto: "alguien@example.com" } })).resolves.toBeUndefined();
    expect(rows).toHaveLength(0);
    expect(err).toHaveBeenCalled();
    expect(JSON.stringify(err.mock.calls)).not.toContain("alguien@example.com");
    err.mockRestore();
  });

  test("si la alerta falló, el siguiente evento la reintenta (no se da por levantada)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await raiseTenantAlert({ kind: "k", severity: "info", tenantId: T1, meta: { contacto: "alguien@example.com" } });
    await raiseTenantAlert({ kind: "k", severity: "info", tenantId: T1 });
    expect(rows).toHaveLength(1);
    err.mockRestore();
  });
});
