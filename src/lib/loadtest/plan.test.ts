import { describe, expect, it } from "vitest";
import { buildScenario, summarize } from "./plan";

const opts = { tenants: 7, rps: 20, seconds: 10, mix: { public: 70, admin: 20, webhook: 10 } };

describe("buildScenario", () => {
  it("es determinista", () => {
    expect(buildScenario(opts)).toEqual(buildScenario({ ...opts }));
  });
  it("respeta la mezcla y el total", () => {
    const ev = buildScenario(opts);
    expect(ev).toHaveLength(200);
    const n = (k: string) => ev.filter((e) => e.kind === k).length;
    expect(n("public")).toBe(140);
    expect(n("admin")).toBe(40);
    expect(n("webhook")).toBe(20);
    expect(ev.every((e, i) => i === 0 || e.at >= ev[i - 1].at)).toBe(true);
    expect(ev[ev.length - 1].at).toBeLessThan(10_000);
  });
  it("reparte las ONG sin sesgo", () => {
    const ev = buildScenario(opts);
    const counts = Array.from({ length: 7 }, (_, t) => ev.filter((e) => e.tenantIndex === t).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(ev.every((e) => e.tenantIndex >= 0 && e.tenantIndex < 7)).toBe(true);
  });
  it("rechaza parámetros inválidos", () => {
    expect(() => buildScenario({ ...opts, tenants: 0 })).toThrow();
    expect(() => buildScenario({ ...opts, mix: { public: 0, admin: 0, webhook: 0 } })).toThrow();
  });
});

describe("summarize", () => {
  it("calcula percentiles", () => {
    const samples = Array.from({ length: 100 }, (_, i) => ({ kind: "public", ms: i + 1, status: 200 }));
    const s = summarize(samples);
    expect([s.p50, s.p95, s.p99]).toEqual([50, 95, 99]);
    expect(s.errorRate).toBe(0);
  });
  it("cuenta 5xx y status 0 como error, no 4xx, y separa por tipo", () => {
    const s = summarize([
      { kind: "public", ms: 10, status: 200 },
      { kind: "public", ms: 20, status: 503 },
      { kind: "webhook", ms: 5, status: 404 },
      { kind: "webhook", ms: 5, status: 0 },
    ]);
    expect(s.errorRate).toBe(0.5);
    expect(s.byKind.public.errorRate).toBe(0.5);
    expect(s.byKind.webhook.errorRate).toBe(0.5);
    expect(summarize([]).p95).toBe(0);
  });
});
