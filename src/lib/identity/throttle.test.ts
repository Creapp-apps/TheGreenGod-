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
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({ rpc, from }) }));

import { checkMfaThrottle, checkThrottle, purgeOldThrottle, recordFailure, recordMfaFailure, recordMfaSuccess, recordSuccess } from "./throttle";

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

  describe("TOTP del superadmin (0042): contador propio, separado del login", () => {
    const U = "AAAAAAAA-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const P = "00000000-0000-4000-8000-0000000000ff";

    it("checkMfaThrottle consulta mfa_throttle_locked_until con (usuario, IP), nunca login_throttle_locked_until", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await expect(checkMfaThrottle(U, "1.2.3.4")).resolves.toEqual({ allowed: true });
      expect(rpc).toHaveBeenCalledWith("mfa_throttle_locked_until", { p_user: U, p_ip: "1.2.3.4" });
      expect(rpc).not.toHaveBeenCalledWith("login_throttle_locked_until", expect.anything());
    });

    it("bloqueado: retryAfterSec redondeado hacia arriba", async () => {
      rpc.mockResolvedValue({ data: new Date(Date.now() + 60_200).toISOString(), error: null });
      await expect(checkMfaThrottle(U, "1.2.3.4")).resolves.toEqual({ allowed: false, retryAfterSec: 61 });
    });

    it("falla cerrado: error de base, excepción o usuario que no es uuid", async () => {
      rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
      expect((await checkMfaThrottle(U, "1.2.3.4")).allowed).toBe(false);
      rpc.mockRejectedValue(new Error("down"));
      expect((await checkMfaThrottle(U, "1.2.3.4")).allowed).toBe(false);
      rpc.mockClear();
      expect((await checkMfaThrottle("no-uuid", "1.2.3.4")).allowed).toBe(false);
      expect(rpc).not.toHaveBeenCalled();
    });

    it("recordMfaFailure llama a mfa_throttle_hit (IP inválida → 0.0.0.0) y no lanza", async () => {
      rpc.mockResolvedValue({ data: null, error: null });
      await recordMfaFailure(U, "x'; drop");
      expect(rpc).toHaveBeenCalledWith("mfa_throttle_hit", { p_user: U, p_ip: "0.0.0.0" });
      expect(rpc).not.toHaveBeenCalledWith("login_throttle_hit", expect.anything());
      rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
      await expect(recordMfaFailure(U, "1.2.3.4")).resolves.toBeUndefined();
    });

    it("recordMfaSuccess borra solo la fila (_platform, mfa:<usuario>, IP)", async () => {
      await recordMfaSuccess(U, "1.2.3.4");
      expect(from).toHaveBeenCalledWith("login_throttle");
      expect(eq).toHaveBeenCalledWith("tenant_id", P);
      expect(eq).toHaveBeenCalledWith("login_email", `mfa:${U.toLowerCase()}`);
      expect(eq).toHaveBeenCalledWith("ip", "1.2.3.4");
    });
  });
});
