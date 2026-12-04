import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const rpc = vi.fn();
const del = vi.fn();
const chain: Record<string, unknown> = {};
const eq = vi.fn(() => chain);
const lt = vi.fn((..._a: unknown[]) => chain);
const or = vi.fn((..._a: unknown[]) => chain);
Object.assign(chain, { eq, lt, or, then: (res: (v: unknown) => unknown) => res(del()) });
const deleteFn = vi.fn(() => chain);
const from = vi.fn(() => ({ delete: deleteFn }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc, from }) }));

import { checkThrottle, purgeOldThrottle, recordFailure, recordSuccess } from "./throttle";

const T = "00000000-0000-0000-0000-000000000001";

describe("throttle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    del.mockReturnValue({ error: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  describe("checkThrottle", () => {
    it("permite si no hay bloqueo", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await expect(checkThrottle(T, " A@B.com ", "1.2.3.4")).resolves.toEqual({ allowed: true });
      expect(rpc).toHaveBeenCalledWith("login_throttle_locked_until", { p_tenant: T, p_email: "a@b.com", p_ip: "1.2.3.4" });
    });

    it("permite si el bloqueo ya venció", async () => {
      rpc.mockResolvedValue({ data: new Date(Date.now() - 1000).toISOString(), error: null });
      await expect(checkThrottle(T, "a@b.com", "1.2.3.4")).resolves.toEqual({ allowed: true });
    });

    it("bloquea con retryAfterSec redondeado hacia arriba", async () => {
      rpc.mockResolvedValue({ data: new Date(Date.now() + 90_500).toISOString(), error: null });
      const r = await checkThrottle(T, "a@b.com", "1.2.3.4");
      expect(r.allowed).toBe(false);
      expect(r.retryAfterSec).toBe(91);
    });

    it("email inválido usa un centinela fijo (anti-enumeración)", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await checkThrottle(T, "no-es-email", "1.2.3.4");
      await checkThrottle(T, "otro basura", "1.2.3.4");
      const e1 = (rpc.mock.calls[0][1] as { p_email: string }).p_email;
      const e2 = (rpc.mock.calls[1][1] as { p_email: string }).p_email;
      expect(e1).toBe(e2);
      expect(e1).not.toBe("*");
    });

    it("IP inválida cae a 0.0.0.0; IPv6 válida se respeta", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await checkThrottle(T, "a@b.com", "x'; drop");
      await checkThrottle(T, "a@b.com", "2001:db8::1");
      expect((rpc.mock.calls[0][1] as { p_ip: string }).p_ip).toBe("0.0.0.0");
      expect((rpc.mock.calls[1][1] as { p_ip: string }).p_ip).toBe("2001:db8::1");
    });

    it("falla cerrado si la RPC falla y loguea solo el code", async () => {
      rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom a@b.com" } });
      await expect(checkThrottle(T, "a@b.com", "1.2.3.4")).resolves.toEqual({ allowed: false, retryAfterSec: 60 });
      const logged = JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls);
      expect(logged).toContain("XX000");
      expect(logged).not.toContain("a@b.com");
    });

    it("falla cerrado si la RPC lanza", async () => {
      rpc.mockRejectedValue(new Error("red"));
      await expect(checkThrottle(T, "a@b.com", "1.2.3.4")).resolves.toEqual({ allowed: false, retryAfterSec: 60 });
    });
  });

  describe("recordFailure", () => {
    it("llama a login_throttle_hit con email normalizado", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await recordFailure(T, " A@B.com", "1.2.3.4");
      expect(rpc).toHaveBeenCalledWith("login_throttle_hit", { p_tenant: T, p_email: "a@b.com", p_ip: "1.2.3.4" });
    });

    it("con email inválido registra contra el centinela", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await recordFailure(T, "basura", "1.2.3.4");
      await checkThrottle(T, "basura", "1.2.3.4");
      expect((rpc.mock.calls[0][1] as { p_email: string }).p_email).toBe((rpc.mock.calls[1][1] as { p_email: string }).p_email);
    });

    it("no lanza si la RPC falla; loguea solo el code", async () => {
      rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "a@b.com" } });
      await expect(recordFailure(T, "a@b.com", "1.2.3.4")).resolves.toBeUndefined();
      expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("a@b.com");
    });

    it("purga de forma oportunista 1 de cada 50 llamadas", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      for (let i = 0; i < 100; i++) await recordFailure(T, "a@b.com", "1.2.3.4");
      await new Promise((r) => setTimeout(r, 0));
      expect(deleteFn).toHaveBeenCalledTimes(2);
    });
  });

  describe("recordSuccess", () => {
    it("borra solo la fila propia (tenant,email,ip)", async () => {
      await recordSuccess(T, " A@B.com", "1.2.3.4");
      expect(from).toHaveBeenCalledWith("login_throttle");
      expect(eq).toHaveBeenCalledWith("tenant_id", T);
      expect(eq).toHaveBeenCalledWith("login_email", "a@b.com");
      expect(eq).toHaveBeenCalledWith("ip", "1.2.3.4");
      expect(eq).not.toHaveBeenCalledWith("login_email", "*");
    });

    it("no lanza si el borrado falla", async () => {
      del.mockReturnValue({ error: { code: "XX000" } });
      await expect(recordSuccess(T, "a@b.com", "1.2.3.4")).resolves.toBeUndefined();
    });
  });

  describe("purgeOldThrottle", () => {
    it("borra filas con window_start y locked_until > 48 h", async () => {
      await purgeOldThrottle();
      expect(from).toHaveBeenCalledWith("login_throttle");
      const cutoff = lt.mock.calls[0][1] as string;
      expect(lt.mock.calls[0][0]).toBe("window_start");
      expect(Math.abs(Date.now() - 48 * 3600_000 - new Date(cutoff).getTime())).toBeLessThan(5000);
      expect(or).toHaveBeenCalledWith(`locked_until.is.null,locked_until.lt.${cutoff}`);
    });

    it("no lanza si falla", async () => {
      del.mockReturnValue({ error: { code: "XX000" } });
      await expect(purgeOldThrottle()).resolves.toBeUndefined();
    });
  });
});
