import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const F1 = "11111111-1111-4111-8111-111111111111";
const F2 = "22222222-2222-4222-8222-222222222222";

const listFactors = vi.fn();
const enroll = vi.fn();
const unenroll = vi.fn();
const challengeAndVerify = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({ auth: { mfa: { listFactors, enroll, unenroll, challengeAndVerify } } }),
}));

const requirePlatformSession = vi.fn();
vi.mock("@/lib/platform/auth", () => ({ requirePlatformSession: () => requirePlatformSession() }));

let headerMap: Record<string, string> = { "x-forwarded-for": "1.2.3.4" };
vi.mock("next/headers", () => ({ headers: async () => new Headers(headerMap) }));

const checkMfaThrottle = vi.fn();
const recordMfaFailure = vi.fn();
const recordMfaSuccess = vi.fn();
vi.mock("@/lib/identity/throttle", () => ({
  checkMfaThrottle: (...a: unknown[]) => checkMfaThrottle(...a),
  recordMfaFailure: (...a: unknown[]) => recordMfaFailure(...a),
  recordMfaSuccess: (...a: unknown[]) => recordMfaSuccess(...a),
}));

const redirect = vi.fn((path: string) => {
  throw new Error(`REDIRECT:${path}`);
});
vi.mock("next/navigation", () => ({ redirect: (p: string) => redirect(p) }));

import { prepareMfa } from "@/lib/platform/mfa";
import { startEnroll, verifyMfa } from "./actions";

const factor = (id: string, status: "verified" | "unverified", factor_type = "totp") => ({ id, status, factor_type });
const factors = (all: ReturnType<typeof factor>[]) => ({
  data: { all, totp: all.filter((f) => f.factor_type === "totp" && f.status === "verified"), phone: [] },
  error: null,
});

function form(factorId: string, code: string) {
  const f = new FormData();
  f.set("factorId", factorId);
  f.set("code", code);
  return f;
}

describe("prepareMfa (GET de la pantalla: solo lee, no crea ni borra factores)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("con un factor TOTP verificado: pide el código (verify)", async () => {
    listFactors.mockResolvedValue(factors([factor(F1, "verified")]));
    await expect(prepareMfa()).resolves.toEqual({ mode: "verify", factorId: F1 });
  });

  it("sin factor verificado (aunque haya uno sin verificar): enroll, sin tocar los factores", async () => {
    listFactors.mockResolvedValue(factors([factor(F1, "unverified")]));
    await expect(prepareMfa()).resolves.toEqual({ mode: "enroll" });
    listFactors.mockResolvedValue(factors([]));
    await expect(prepareMfa()).resolves.toEqual({ mode: "enroll" });
    expect(enroll).not.toHaveBeenCalled();
    expect(unenroll).not.toHaveBeenCalled();
  });

  it("error al listar: modo error", async () => {
    listFactors.mockResolvedValue({ data: null, error: { message: "x" } });
    await expect(prepareMfa()).resolves.toEqual({ mode: "error" });
  });
});

describe("startEnroll (botón \"Generar código QR\")", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePlatformSession.mockResolvedValue({ id: "admin-1", role: "owner", currentLevel: "aal1", nextLevel: "aal1" });
    unenroll.mockResolvedValue({ data: {}, error: null });
    enroll.mockResolvedValue({
      data: { id: F2, type: "totp", totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "SECRETO", uri: "otpauth://x" } },
      error: null,
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("exige la sesión de superadmin", async () => {
    requirePlatformSession.mockRejectedValue(new Error("REDIRECT:/plataforma/login"));
    await expect(startEnroll()).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(enroll).not.toHaveBeenCalled();
  });

  it("borra los TOTP sin verificar que quedaron y enrola uno nuevo: devuelve QR y clave", async () => {
    listFactors.mockResolvedValue(factors([factor(F1, "unverified")]));
    await expect(startEnroll()).resolves.toEqual({ factorId: F2, qrCode: "data:image/svg+xml;utf-8,<svg/>", secret: "SECRETO" });
    expect(unenroll).toHaveBeenCalledWith({ factorId: F1 });
    expect(enroll).toHaveBeenCalledWith(expect.objectContaining({ factorType: "totp" }));
  });

  it("si ya hay un factor verificado, no enrola otro", async () => {
    listFactors.mockResolvedValue(factors([factor(F1, "verified")]));
    const r = await startEnroll();
    expect(r).toEqual({ error: expect.any(String) });
    expect(enroll).not.toHaveBeenCalled();
    expect(unenroll).not.toHaveBeenCalled();
  });

  it("error al listar o al enrolar: mensaje de error", async () => {
    listFactors.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await startEnroll()).toEqual({ error: expect.any(String) });
    listFactors.mockResolvedValue(factors([]));
    enroll.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await startEnroll()).toEqual({ error: expect.any(String) });
  });
});

describe("verifyMfa", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePlatformSession.mockResolvedValue({ id: "admin-1", role: "owner", currentLevel: "aal1", nextLevel: "aal2" });
    listFactors.mockResolvedValue(factors([factor(F1, "verified")]));
    challengeAndVerify.mockResolvedValue({ data: {}, error: null });
    headerMap = { "x-forwarded-for": "1.2.3.4" };
    checkMfaThrottle.mockResolvedValue({ allowed: true });
    recordMfaFailure.mockResolvedValue(undefined);
    recordMfaSuccess.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("exige la sesión de superadmin antes de todo", async () => {
    requirePlatformSession.mockRejectedValue(new Error("REDIRECT:/plataforma/login"));
    await expect(verifyMfa(undefined, form(F1, "123456"))).rejects.toThrow("REDIRECT:/plataforma/login");
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  it("código correcto: challenge + verify y al panel", async () => {
    await expect(verifyMfa(undefined, form(F1, "123 456"))).rejects.toThrow(/^REDIRECT:\/plataforma$/);
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: F1, code: "123456" });
  });

  it("código con formato inválido: error sin llamar a Supabase", async () => {
    const r = await verifyMfa(undefined, form(F1, "12a"));
    expect(r.error).toBeTruthy();
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  it("factor que no es del usuario: error sin verificar", async () => {
    const r = await verifyMfa(undefined, form(F2, "123456"));
    expect(r.error).toBeTruthy();
    expect(challengeAndVerify).not.toHaveBeenCalled();
  });

  it("código incorrecto: error genérico, sigue en la pantalla", async () => {
    challengeAndVerify.mockResolvedValue({ data: null, error: { message: "Invalid TOTP code entered" } });
    await expect(verifyMfa(undefined, form(F1, "000000"))).resolves.toEqual({
      error: "El código no es válido. Probá con el que muestra la app ahora.",
    });
  });

  it("primer código de un factor recién enrolado (sin verificar): también se acepta", async () => {
    listFactors.mockResolvedValue(factors([factor(F2, "unverified")]));
    await expect(verifyMfa(undefined, form(F2, "654321"))).rejects.toThrow(/^REDIRECT:\/plataforma$/);
    expect(challengeAndVerify).toHaveBeenCalledWith({ factorId: F2, code: "654321" });
  });

  it("código incorrecto: suma un fallo para (usuario de la sesión, IP); nunca por un dato del formulario", async () => {
    challengeAndVerify.mockResolvedValue({ data: null, error: { message: "Invalid TOTP code entered" } });
    const f = form(F1, "000000");
    f.set("userId", "otro-usuario");
    await verifyMfa(undefined, f);
    expect(checkMfaThrottle).toHaveBeenCalledWith("admin-1", "1.2.3.4");
    expect(recordMfaFailure).toHaveBeenCalledWith("admin-1", "1.2.3.4");
    expect(recordMfaSuccess).not.toHaveBeenCalled();
  });

  it("bloqueado: mensaje de demasiados intentos y ni se llama a GoTrue", async () => {
    checkMfaThrottle.mockResolvedValue({ allowed: false, retryAfterSec: 900 });
    await expect(verifyMfa(undefined, form(F1, "123456"))).resolves.toEqual({ error: "Demasiados intentos. Probá de nuevo en unos minutos." });
    expect(challengeAndVerify).not.toHaveBeenCalled();
    expect(recordMfaFailure).not.toHaveBeenCalled();
  });

  it("código correcto: limpia el contador de (usuario, IP)", async () => {
    await expect(verifyMfa(undefined, form(F1, "123456"))).rejects.toThrow(/^REDIRECT:\/plataforma$/);
    expect(recordMfaSuccess).toHaveBeenCalledWith("admin-1", "1.2.3.4");
  });

  it("sin IP en producción no verifica (falla cerrado)", async () => {
    headerMap = {};
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(verifyMfa(undefined, form(F1, "123456"))).resolves.toEqual({ error: "Demasiados intentos. Probá de nuevo en unos minutos." });
      expect(challengeAndVerify).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
