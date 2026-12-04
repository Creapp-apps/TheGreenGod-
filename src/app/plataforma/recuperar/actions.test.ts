import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

let headerMap: Record<string, string> = {};
vi.mock("next/headers", () => ({ headers: async () => new Headers(headerMap) }));

const pending: (() => Promise<unknown> | unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));

const requestReset = vi.fn();
const platformLinkBase = vi.fn();
vi.mock("@/lib/identity/reset", () => ({
  requestReset: (...a: unknown[]) => requestReset(...a),
  platformLinkBase: () => platformLinkBase(),
}));
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({}) }));

let platform = true;
vi.mock("@/lib/platform/auth", () => ({ isPlatformRequest: async () => platform }));
const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));

import { RESET_SENT_MESSAGE } from "@/app/recuperar/messages";
import { requestPlatformPasswordReset } from "./actions";

const P = "00000000-0000-4000-8000-0000000000ff";
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const runAfter = async () => {
  for (const fn of pending.splice(0)) await fn();
};

describe("requestPlatformPasswordReset (/plataforma/recuperar)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pending.length = 0;
    platform = true;
    headerMap = { "x-forwarded-for": "1.2.3.4" };
    platformLinkBase.mockReturnValue("https://app.miong.com.ar");
    requestReset.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("en el host de plataforma: mensaje fijo y pedido en `_platform` con la base de PLATFORM_HOST (ignora datos del form)", async () => {
    const r = await requestPlatformPasswordReset(undefined, form({ email: "root@x.com", tenant_id: "otra", host: "evil.example" }));
    expect(r).toEqual({ message: RESET_SENT_MESSAGE });
    expect(requestReset).not.toHaveBeenCalled();
    await runAfter();
    expect(requestReset).toHaveBeenCalledWith(P, "root@x.com", "1.2.3.4", "https://app.miong.com.ar");
  });

  it("fuera del host de plataforma: 404, sin pedido", async () => {
    platform = false;
    await expect(requestPlatformPasswordReset(undefined, form({ email: "root@x.com" }))).rejects.toThrow("NOT_FOUND");
    expect(pending).toHaveLength(0);
  });

  it("email vacío: pide completarlo", async () => {
    await expect(requestPlatformPasswordReset(undefined, form({ email: " " }))).resolves.toEqual({ error: "Escribí tu email." });
    expect(pending).toHaveLength(0);
  });

  it("si requestReset falla, misma respuesta y no se loguea el email", async () => {
    requestReset.mockRejectedValue(new Error("boom root@x.com"));
    await expect(requestPlatformPasswordReset(undefined, form({ email: "root@x.com" }))).resolves.toEqual({ message: RESET_SENT_MESSAGE });
    await runAfter();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("root@x.com");
  });

  it("sin IP en producción: misma respuesta y no se pide nada", async () => {
    headerMap = {};
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(requestPlatformPasswordReset(undefined, form({ email: "root@x.com" }))).resolves.toEqual({ message: RESET_SENT_MESSAGE });
      expect(pending).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
