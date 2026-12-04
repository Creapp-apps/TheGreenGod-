import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMailer, getOutbox, clearOutbox } from "./mailer";

const msg = { to: "a@b.com", subject: "Hola", html: "<p>x</p>", text: "enlace https://x.test/t", fromName: "The Green God" };

describe("getMailer", () => {
  beforeEach(() => {
    clearOutbox();
    vi.stubEnv("MAIL_FROM", "no-reply@x.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("con RESEND_API_KEY usa Resend por fetch", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await expect(getMailer().send(msg)).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer re_123");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ to: "a@b.com", from: "The Green God <no-reply@x.test>", subject: "Hola" });
  });

  it("Resend con error HTTP o red caída devuelve ok:false sin lanzar", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 422 }));
    await expect(getMailer().send(msg)).resolves.toEqual({ ok: false });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("net")));
    await expect(getMailer().send(msg)).resolves.toEqual({ ok: false });
  });

  it("sin clave en desarrollo: consola, guarda en outbox y loguea", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(getMailer().send(msg)).resolves.toEqual({ ok: true });
    expect(getOutbox()).toEqual([msg]);
    expect(info).toHaveBeenCalled();
    info.mockRestore();
  });

  it("sin clave en producción: ok:false, sin lanzar ni loguear el enlace", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(getMailer().send(msg)).resolves.toEqual({ ok: false });
    const logged = JSON.stringify([...info.mock.calls, ...err.mock.calls]);
    expect(logged).not.toContain("https://x.test/t");
    expect(getOutbox()).toEqual([]);
    info.mockRestore();
    err.mockRestore();
  });
});
