import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { runFanout } from "./fanout";

const IDS = ["tenant-secreto-1", "tenant-secreto-2", "tenant-secreto-3"];
const base = { budgetMs: 50_000, perTenantMs: 1_000 };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("runFanout", () => {
  test("hardDeadlineMs recorta el timeout de cada ONG: ninguna corre más allá del tope", async () => {
    const p = runFanout(
      { tenantIds: ["a", "b", "c"], budgetMs: 10_000, perTenantMs: 5_000, hardDeadlineMs: 6_000, concurrency: 1 },
      () => new Promise<number>(() => {}),
    );
    // a cuelga 5 s (perTenantMs); b arranca con 1 s restante y se corta al tope; c queda salteada
    await vi.advanceTimersByTimeAsync(6_000);
    const { results, skipped } = await p;
    expect(results).toHaveLength(2);
    expect(results.every((r) => !r.ok && r.timedOut)).toBe(true);
    expect(skipped).toEqual(["c"]);
  });

  test("una ONG que lanza no frena a las demás", async () => {
    const { results, skipped } = await runFanout({ ...base, tenantIds: IDS }, async (id) => {
      if (id === IDS[1]) throw new Error("boom");
      return id.length;
    });
    expect(skipped).toEqual([]);
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.find((r) => r.tenantId === IDS[1])).toMatchObject({ ok: false, error: "error", timedOut: false });
  });

  test("una ONG que cuelga se corta a perTenantMs y las demás siguen", async () => {
    let aborted = false;
    const p = runFanout({ ...base, tenantIds: IDS, concurrency: 1 }, (id, signal) => {
      if (id === IDS[0]) {
        signal.addEventListener("abort", () => (aborted = true));
        return new Promise<number>(() => {});
      }
      return Promise.resolve(1);
    });
    await vi.advanceTimersByTimeAsync(1_000);
    const { results } = await p;
    expect(aborted).toBe(true);
    expect(results.find((r) => r.tenantId === IDS[0])).toMatchObject({ ok: false, error: "timeout", timedOut: true });
    expect(results.filter((r) => r.ok)).toHaveLength(2);
  });

  test("al agotarse budgetMs el resto queda en skipped", async () => {
    let t = 0;
    const { results, skipped } = await runFanout(
      { ...base, budgetMs: 100, tenantIds: IDS, concurrency: 1, now: () => t },
      async () => {
        t += 150;
        return 1;
      },
    );
    expect(results).toHaveLength(1);
    expect(skipped).toEqual([IDS[1], IDS[2]]);
  });

  test("concurrency limita las ejecuciones simultáneas", async () => {
    let live = 0;
    let max = 0;
    const ids = Array.from({ length: 10 }, (_, i) => `t${i}`);
    const p = runFanout({ ...base, perTenantMs: 10_000, tenantIds: ids, concurrency: 3 }, async () => {
      live++;
      max = Math.max(max, live);
      await new Promise((r) => setTimeout(r, 50));
      live--;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    const { results } = await p;
    expect(results).toHaveLength(10);
    expect(max).toBe(3);
  });

  test("el error no contiene el tenantId ni el mensaje original más allá de un código", async () => {
    const { results } = await runFanout({ ...base, tenantIds: [IDS[0]] }, async () => {
      throw new Error(`falló ${IDS[0]} token=abc`);
    });
    const err = (results[0] as { error: string }).error;
    expect(err).toBe("error");
    expect(err).not.toContain(IDS[0]);
    expect(err).not.toContain("abc");
  });
});
