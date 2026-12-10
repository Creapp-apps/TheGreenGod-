import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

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

  it("Resend lleva los adjuntos en base64", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await getMailer().send({ ...msg, attachments: [{ filename: "a.pdf", content: new Uint8Array([1, 2, 3]), contentType: "application/pdf" }] });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).attachments).toEqual([{ filename: "a.pdf", content: "AQID", content_type: "application/pdf" }]);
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

describe("endurecimiento", () => {
  const ALIAS = "u_11111111-1111-4111-8111-111111111111@t-000000000000.id.miong.invalid";
  beforeEach(() => {
    clearOutbox();
    vi.stubEnv("MAIL_FROM", "no-reply@x.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("Resend: timeout de 8s; un fetch que nunca resuelve aborta y devuelve ok:false", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const c = new AbortController();
      setTimeout(() => c.abort(), 0);
      return c.signal;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new Error("abort"))))),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(getMailer().send(msg)).resolves.toEqual({ ok: false });
    expect(timeout).toHaveBeenCalledWith(8000);
  });

  it("fromName sin @ ni : (no se hace pasar por una casilla)", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await getMailer().send({ ...msg, fromName: "soporte@banco.com: ONG" });
    const from: string = JSON.parse(fetchMock.mock.calls[0][1].body).from;
    expect(from.slice(0, -" <no-reply@x.test>".length)).not.toMatch(/[@:]/);
  });

  it("sanea fromName: sin <>\",; ni saltos de línea", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await getMailer().send({ ...msg, fromName: 'Ana" <evil@x.com>\r\nBcc: a@b.com' });
    const from: string = JSON.parse(fetchMock.mock.calls[0][1].body).from;
    expect(from.endsWith(" <no-reply@x.test>")).toBe(true);
    const name = from.slice(0, -" <no-reply@x.test>".length);
    expect(name).not.toMatch(/[<>",;\r\n]/);
  });

  it("fromName vacío tras sanear: usa MAIL_FROM solo", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await getMailer().send({ ...msg, fromName: '<>"' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).from).toBe("no-reply@x.test");
  });

  it("rechaza destinatarios alias en Resend sin llamar a fetch ni loguear", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_123");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(getMailer().send({ ...msg, to: ALIAS })).resolves.toEqual({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify([...err.mock.calls, ...info.mock.calls])).not.toContain("miong.invalid");
  });

  it("rechaza destinatarios alias en consola sin guardar ni loguear", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(getMailer().send({ ...msg, to: ALIAS })).resolves.toEqual({ ok: false });
    expect(getOutbox()).toEqual([]);
    expect(JSON.stringify([...err.mock.calls, ...info.mock.calls])).not.toContain("https://x.test/t");
    expect(JSON.stringify([...err.mock.calls, ...info.mock.calls])).not.toContain("miong.invalid");
  });
});
