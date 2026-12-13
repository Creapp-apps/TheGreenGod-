import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

let headerMap: Record<string, string> = {};
vi.mock("next/headers", () => ({ headers: async () => new Headers(headerMap) }));

// after() corre la tarea después de responder; en el test se guarda y se corre a mano.
const pending: (() => Promise<unknown> | unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));

const requestReset = vi.fn();
vi.mock("@/lib/identity/reset", () => ({
  requestReset: (...a: unknown[]) => requestReset(...a),
  linkBaseFor: (t: { host: string }) => `https://${t.host}`,
}));
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({}) }));

const T = "00000000-0000-4000-8000-000000000001";
const resolveRequestTenant = vi.fn();
vi.mock("@/lib/tenant/current", () => ({ getOngTenant: () => resolveRequestTenant() }));
const BASE = "https://tgg.miong.com.ar";

import { requestPasswordReset } from "./actions";
import { RESET_SENT_MESSAGE } from "./messages";

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
const runAfter = async () => {
  for (const fn of pending.splice(0)) await fn();
};

describe("requestPasswordReset (server action)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pending.length = 0;
    headerMap = { "x-forwarded-for": "1.2.3.4" };
    resolveRequestTenant.mockResolvedValue({ id: T, slug: "tgg", name: "TGG", host: "tgg.miong.com.ar" });
    requestReset.mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.unstubAllEnvs());

  it("mensaje fijo exacto", () => {
    expect(RESET_SENT_MESSAGE).toBe("Si el email existe, te mandamos un enlace para restablecer tu contraseña. Si no lo ves en tu bandeja de entrada, revisá las carpetas SPAM o PROMOCIONES.");
  });

  it("email vacío: pide completarlo, sin pedido", async () => {
    await expect(requestPasswordReset(undefined, form({ email: "  " }))).resolves.toEqual({ error: "Escribí tu email." });
    expect(pending).toHaveLength(0);
  });

  it("responde el mensaje fijo y pide el reset después de responder, con la ONG del servidor", async () => {
    const r = await requestPasswordReset(undefined, form({ email: "ana@club.com", tenant_id: "otra-ong" }));
    expect(r).toEqual({ message: RESET_SENT_MESSAGE });
    expect(requestReset).not.toHaveBeenCalled();
    await runAfter();
    expect(requestReset).toHaveBeenCalledWith(T, "ana@club.com", "1.2.3.4", BASE);
  });

  it("misma respuesta exista o no el email", async () => {
    const a = await requestPasswordReset(undefined, form({ email: "ana@club.com" }));
    const b = await requestPasswordReset(undefined, form({ email: "nadie@club.com" }));
    expect(a).toEqual(b);
  });

  it("si requestReset falla igual se responde lo mismo (y no se loguea el email)", async () => {
    requestReset.mockRejectedValue(new Error("boom ana@club.com"));
    const r = await requestPasswordReset(undefined, form({ email: "ana@club.com" }));
    expect(r).toEqual({ message: RESET_SENT_MESSAGE });
    await runAfter();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("ana@club.com");
  });

  it("IP ausente en producción: misma respuesta, sin pedido (falla cerrado)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    headerMap = {};
    await expect(requestPasswordReset(undefined, form({ email: "ana@club.com" }))).resolves.toEqual({ message: RESET_SENT_MESSAGE });
    expect(pending).toHaveLength(0);
  });

  it("IP ausente en desarrollo: usa 0.0.0.0", async () => {
    vi.stubEnv("NODE_ENV", "development");
    headerMap = {};
    await requestPasswordReset(undefined, form({ email: "ana@club.com" }));
    await runAfter();
    expect(requestReset).toHaveBeenCalledWith(T, "ana@club.com", "0.0.0.0", BASE);
  });

  it("si no se puede resolver la ONG: error genérico, sin pedido", async () => {
    resolveRequestTenant.mockRejectedValue(new Error("db"));
    await expect(requestPasswordReset(undefined, form({ email: "ana@club.com" }))).resolves.toEqual({
      error: "No pudimos procesar el pedido. Probá de nuevo en unos minutos.",
    });
    expect(pending).toHaveLength(0);
  });
});
