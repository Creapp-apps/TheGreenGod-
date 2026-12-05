import { describe, expect, test } from "vitest";
import {
  createHostCache,
  HOST_CACHE_INACTIVE_TTL_MS,
  HOST_CACHE_MAX,
  HOST_CACHE_NEGATIVE_MAX,
  HOST_CACHE_NEGATIVE_TTL_MS,
  HOST_CACHE_TTL_MS,
  type HostResolution,
} from "./host-cache";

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

  test("host-cache inactive vence a los 5 s (tenant sigue en 30 s)", () => {
    const { cache, at } = make();
    expect(HOST_CACHE_INACTIVE_TTL_MS).toBe(5_000);
    at(0);
    cache.set("a.test", { kind: "inactive", tenant: { id: "a", slug: "a", name: "A", host: "a.test" } });
    cache.set("b.test", tenant("b", "b.test"));
    at(4_999);
    expect(cache.get("a.test")).toBeDefined();
    at(5_000);
    expect(cache.get("a.test")).toBeUndefined();
    expect(cache.get("b.test")).toBeDefined();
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

  test("una ONG inactiva queda ligada a su id y invalidateTenant también vacía los not_found (reactivación o alta al instante)", () => {
    const { cache } = make();
    cache.set("a.test", { kind: "inactive", tenant: { id: "a", slug: "a", name: "A", host: "a.test" } });
    cache.set("recien-activa.test", { kind: "not_found" });
    cache.set("b.test", tenant("b", "b.test"));
    cache.invalidateTenant("a");
    expect(cache.get("a.test")).toBeUndefined();
    expect(cache.get("recien-activa.test")).toBeUndefined();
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

  test("constante del límite de not_found", () => {
    expect(HOST_CACHE_NEGATIVE_MAX).toBe(200);
  });

  test("muchos not_found no desalojan ONG reales; los not_found tienen su propio límite", () => {
    const cache = createHostCache({ ttlMs: 30_000, negativeTtlMs: 5_000, maxEntries: 3, maxNegativeEntries: 2, now: () => 0 });
    cache.set("a.test", tenant("a", "a.test"));
    for (let i = 0; i < 50; i++) cache.set(`x${i}.test`, { kind: "not_found" });
    expect(cache.get("a.test")).toBeDefined();
    // solo quedan los 2 not_found más nuevos
    expect(cache.get("x47.test")).toBeUndefined();
    expect(cache.get("x48.test")).toEqual({ kind: "not_found" });
    expect(cache.get("x49.test")).toEqual({ kind: "not_found" });
  });

  test("un host que pasa de not_found a real (y al revés) no queda duplicado", () => {
    const { cache } = make();
    cache.set("a.test", { kind: "not_found" });
    cache.set("a.test", tenant("a", "a.test"));
    expect(cache.get("a.test")).toMatchObject({ kind: "tenant" });
    cache.set("a.test", { kind: "not_found" });
    expect(cache.get("a.test")).toEqual({ kind: "not_found" });
  });

  test("invalidateTenant también borra las redirecciones de esa ONG", () => {
    const { cache } = make();
    cache.set("vieja.test", { kind: "redirect", location: "https://a.test" }, "a");
    cache.set("otra.test", { kind: "redirect", location: "https://b.test" }, "b");
    cache.invalidateTenant("a");
    expect(cache.get("vieja.test")).toBeUndefined();
    expect(cache.get("otra.test")).toBeDefined();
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

describe("instancia compartida entre bundles", () => {
  test("dos copias del módulo (proxy y actions de Next) comparten el mismo caché: invalidar en una vale en la otra", async () => {
    const { vi } = await import("vitest");
    vi.resetModules();
    const a = await import("./host-cache");
    vi.resetModules();
    const b = await import("./host-cache");
    expect(a).not.toBe(b);
    expect(a.hostCache).toBe(b.hostCache);
    a.hostCache.set("x.test", tenant("t1", "x.test"));
    b.hostCache.invalidateTenant("t1");
    expect(a.hostCache.get("x.test")).toBeUndefined();
  });
});
