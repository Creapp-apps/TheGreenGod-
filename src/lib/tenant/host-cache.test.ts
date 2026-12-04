import { describe, expect, test } from "vitest";
import { createHostCache, HOST_CACHE_MAX, HOST_CACHE_NEGATIVE_TTL_MS, HOST_CACHE_TTL_MS, type HostResolution } from "./host-cache";

const tenant = (id: string, host: string): HostResolution => ({ kind: "tenant", tenant: { id, slug: id, name: id.toUpperCase(), host } });

function make(maxEntries = 100) {
  let t = 0;
  const cache = createHostCache({ ttlMs: 30_000, negativeTtlMs: 5_000, maxEntries, now: () => t });
  return { cache, at: (ms: number) => (t = ms) };
}

describe("hostCache", () => {
  test("constantes de la spec", () => {
    expect([HOST_CACHE_TTL_MS, HOST_CACHE_NEGATIVE_TTL_MS, HOST_CACHE_MAX]).toEqual([30_000, 5_000, 1_000]);
  });

  test("vence a los 30 s; not_found a los 5 s", () => {
    const { cache, at } = make();
    at(0);
    cache.set("a.test", tenant("a", "a.test"));
    cache.set("x.test", { kind: "not_found" });
    at(4_999);
    expect(cache.get("x.test")).toEqual({ kind: "not_found" });
    at(5_000);
    expect(cache.get("x.test")).toBeUndefined();
    at(29_999);
    expect(cache.get("a.test")).toBeDefined();
    at(30_000);
    expect(cache.get("a.test")).toBeUndefined();
  });

  test("invalidateTenant borra todos los hosts de esa ONG", () => {
    const { cache } = make();
    cache.set("a1.test", tenant("a", "a1.test"));
    cache.set("a2.test", tenant("a", "a2.test"));
    cache.set("b.test", tenant("b", "b.test"));
    cache.invalidateTenant("a");
    expect(cache.get("a1.test")).toBeUndefined();
    expect(cache.get("a2.test")).toBeUndefined();
    expect(cache.get("b.test")).toBeDefined();
  });

  test("invalidateHost y clear", () => {
    const { cache } = make();
    cache.set("a.test", tenant("a", "a.test"));
    cache.set("b.test", tenant("b", "b.test"));
    cache.invalidateHost("a.test");
    expect(cache.get("a.test")).toBeUndefined();
    expect(cache.get("b.test")).toBeDefined();
    cache.clear();
    expect(cache.get("b.test")).toBeUndefined();
  });

  test("no supera maxEntries (saca el más viejo)", () => {
    const { cache } = make(2);
    cache.set("1.test", tenant("a", "1.test"));
    cache.set("2.test", tenant("b", "2.test"));
    cache.set("3.test", tenant("c", "3.test"));
    expect(cache.get("1.test")).toBeUndefined();
    expect(cache.get("2.test")).toBeDefined();
    expect(cache.get("3.test")).toBeDefined();
    // re-guardar un host existente lo hace el más nuevo
    cache.set("2.test", tenant("b", "2.test"));
    cache.set("4.test", tenant("d", "4.test"));
    expect(cache.get("3.test")).toBeUndefined();
    expect(cache.get("2.test")).toBeDefined();
  });
});
