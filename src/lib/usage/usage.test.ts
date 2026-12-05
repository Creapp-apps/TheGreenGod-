import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

let rpcResult: { data: unknown; error: { message: string } | null };
const rpc = vi.fn(async () => rpcResult);
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({ rpc }) }));

const raiseTenantAlert = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/alerts", () => ({ raiseTenantAlert: (...a: unknown[]) => raiseTenantAlert(...a) }));

import { bumpUsage, peekUsage } from "./usage";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const reply = (month_total: number, month_limit: number | null, hard_block = false) => {
  rpcResult = { data: [{ month_total, month_limit, hard_block }], error: null };
};

beforeEach(() => {
  rpc.mockClear();
  raiseTenantAlert.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("bumpUsage", () => {
  test("llama a usage_bump con ONG, métrica y cantidad", async () => {
    reply(1, null);
    await bumpUsage(T, "messages_out", 3);
    expect(rpc).toHaveBeenCalledWith("usage_bump", { p_tenant: T, p_metric: "messages_out", p_n: 3 });
  });

  test("ok bajo el 80 %", async () => {
    reply(79, 100);
    expect(await bumpUsage(T, "messages_out")).toEqual({ level: "ok", monthTotal: 79, limit: 100 });
    expect(console.warn).not.toHaveBeenCalled();
  });

  test("soft entre 80 % y 100 %: levanta la alerta del día (sin console.warn por cada bump)", async () => {
    reply(80, 100);
    expect((await bumpUsage(T, "nlu_calls")).level).toBe("soft");
    expect(raiseTenantAlert).toHaveBeenCalledWith({
      kind: "usage_soft_limit",
      severity: "warning",
      tenantId: T,
      scope: "nlu_calls",
      meta: { metric: "nlu_calls", month_total: 80, month_limit: 100 },
    });
    expect(console.warn).not.toHaveBeenCalled();
  });

  test("hard: alerta crítica del día", async () => {
    reply(101, 100, true);
    expect((await bumpUsage(T, "messages_out")).level).toBe("hard");
    expect(raiseTenantAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "usage_hard_limit", severity: "critical", tenantId: T, scope: "messages_out" }));
  });

  test("bajo el 80 % no hay alerta; si la alerta lanzara, el nivel igual se devuelve", async () => {
    reply(10, 100);
    await bumpUsage(T, "messages_out");
    expect(raiseTenantAlert).not.toHaveBeenCalled();
    reply(90, 100);
    raiseTenantAlert.mockRejectedValue(new Error("boom"));
    expect((await bumpUsage(T, "messages_out")).level).toBe("ok"); // la excepción cae al falla-abierto de usage
  });

  test("soft sobre el tope con hard_block=false", async () => {
    reply(150, 100, false);
    expect(await bumpUsage(T, "messages_out")).toEqual({ level: "soft", monthTotal: 150, limit: 100 });
  });

  test("hard sobre el tope con hard_block=true; en el tope exacto es soft", async () => {
    reply(101, 100, true);
    expect((await bumpUsage(T, "messages_out")).level).toBe("hard");
    reply(100, 100, true);
    expect((await bumpUsage(T, "messages_out")).level).toBe("soft");
  });

  test("sin tope -> ok", async () => {
    reply(5000, null, true);
    expect(await bumpUsage(T, "messages_in")).toEqual({ level: "ok", monthTotal: 5000, limit: null });
  });

  test("falla el RPC -> ok (falla abierto) con console.error", async () => {
    rpcResult = { data: null, error: { message: "boom" } };
    expect(await bumpUsage(T, "messages_out")).toEqual({ level: "ok", monthTotal: 0, limit: null });
    expect(console.error).toHaveBeenCalled();
  });

  test("el RPC lanza -> ok con console.error", async () => {
    rpc.mockRejectedValueOnce(new Error("red"));
    expect((await bumpUsage(T, "messages_out")).level).toBe("ok");
    expect(console.error).toHaveBeenCalled();
  });
});

describe("peekUsage", () => {
  test("llama a usage_bump con p_n 0 (no suma)", async () => {
    reply(5, 100);
    await peekUsage(T, "messages_out");
    expect(rpc).toHaveBeenCalledWith("usage_bump", { p_tenant: T, p_metric: "messages_out", p_n: 0 });
  });

  test("hard cuando el total ya llegó al tope con hard_block (el próximo envío lo pasaría)", async () => {
    reply(100, 100, true);
    expect((await peekUsage(T, "messages_out")).level).toBe("hard");
    reply(99, 100, true);
    expect((await peekUsage(T, "messages_out")).level).toBe("soft");
    reply(100, 100, false);
    expect((await peekUsage(T, "messages_out")).level).toBe("soft");
  });

  test("sin tope o con el RPC caído -> ok", async () => {
    reply(5000, null, true);
    expect((await peekUsage(T, "messages_out")).level).toBe("ok");
    rpcResult = { data: null, error: { message: "boom" } };
    expect((await peekUsage(T, "messages_out")).level).toBe("ok");
  });
});
