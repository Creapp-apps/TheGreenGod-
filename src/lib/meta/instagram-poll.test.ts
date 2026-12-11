import { describe, expect, it, vi } from "vitest";

vi.mock("./receive", () => ({ handleEvent: vi.fn() }));
vi.mock("@/lib/bot/runner", () => ({ maybeRunBot: vi.fn() }));
vi.mock("./ig-profile", () => ({ fetchIgProfile: vi.fn(async () => null) }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: vi.fn() }));
import { handleEvent } from "./receive";
import { maybeRunBot } from "@/lib/bot/runner";
import { parseGraphTime, pickInbound, toWebhookPayload, POLL_WINDOW_MS } from "./instagram-poll";

const SELF = "17841418777758771";
const NOW = Date.parse("2026-12-02T00:05:00Z");
const msg = (id: string, from: string, time: string, message = "Hola") => ({
  id,
  from: { id: from },
  created_time: time,
  message,
});

describe("instagram-poll", () => {
  it("parsea el offset sin dos puntos", () => {
    expect(parseGraphTime("2026-12-02T00:00:10+0000")).toBe(Date.parse("2026-12-02T00:00:10Z"));
  });

  it("deja solo entrantes recientes, de más viejo a más nuevo", () => {
    const out = pickInbound(
      [
        msg("b", "1", "2026-12-02T00:04:00+0000"),
        msg("a", "1", "2026-12-02T00:02:00+0000"),
        msg("echo", SELF, "2026-12-02T00:03:00+0000"),
        msg("old", "1", "2026-12-01T23:00:00+0000"),
        { id: "media", from: { id: "1" }, created_time: "2026-12-02T00:04:30+0000" },
      ],
      SELF,
      NOW,
    );
    // «media» (sin texto: foto, audio…) también entra: se registra como adjunto.
    expect(out.map((m) => m.id)).toEqual(["a", "b", "media"]);
    expect(POLL_WINDOW_MS).toBe(1_800_000);
  });

  it("arma el mismo payload que el webhook", () => {
    const p = toWebhookPayload(SELF, msg("m1", "99", "2026-12-02T00:04:00+0000", "Hola"));
    const ev = p.entry[0].messaging[0];
    expect(p.object).toBe("instagram");
    expect(ev.sender.id).toBe("99");
    expect(ev.message).toEqual({ mid: "m1", text: "Hola" });
  });

  it("un mensaje sin texto sale como adjunto, como el del webhook", () => {
    const p = toWebhookPayload(SELF, { id: "m2", from: { id: "99" }, created_time: "2026-12-02T00:04:00+0000" });
    expect(p.entry[0].messaging[0].message).toEqual({ mid: "m2", attachments: [{ type: "adjunto" }] });
  });
});

describe("pollInstagram sin igUserId", () => {
  it("devuelve 0 sin llamar a Meta", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const { pollInstagram } = await import("./instagram-poll");
    expect(await pollInstagram("t1", { appSecret: "s", verifyToken: "v", graphToken: "g" })).toBe(0);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("pollInstagram: un solo run del bot por conversación", () => {
  const CREDS = { appSecret: "s", verifyToken: "v", graphToken: "g", igUserId: SELF };
  const nowIso = (s: number) => new Date(Date.now() - 60_000 + s * 1000).toISOString().replace(/\.\d+Z$/, "+0000");
  const dbStub = { from: () => ({ select: () => ({ eq: () => ({ is: () => ({ order: () => ({ limit: async () => ({ data: [] }) }) }) }) }) }) };

  async function setup(messages: ReturnType<typeof msg>[], isNew: (mid: string) => boolean = () => true) {
    const { getTenantDb } = await import("@/lib/tenant/db");
    vi.mocked(getTenantDb).mockReturnValue(dbStub as never);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ data: [{ messages: { data: messages } }] }) })));
    vi.mocked(maybeRunBot).mockReset();
    vi.mocked(handleEvent).mockReset();
    vi.mocked(handleEvent).mockImplementation(async (_t, _c, payload: any, opts) => {
      const ev = payload.entry[0].messaging[0];
      expect(opts).toEqual({ deferBot: true });
      if (!isNew(ev.message.mid)) return [];
      return [{ channel: "instagram", externalId: ev.sender.id, text: ev.message.text, interactiveId: null, messageExternalId: ev.message.mid }];
    });
    return (await import("./instagram-poll")).pollInstagram;
  }

  it("3 mensajes de la misma conversación: bot una vez, sobre el último, sin espera", async () => {
    const poll = await setup([msg("m3", "1", nowIso(3), "tres"), msg("m1", "1", nowIso(1), "uno"), msg("m2", "1", nowIso(2), "dos")]);
    expect(await poll("t1", CREDS)).toBe(3);
    expect(handleEvent).toHaveBeenCalledTimes(3);
    expect(maybeRunBot).toHaveBeenCalledTimes(1);
    expect(maybeRunBot).toHaveBeenCalledWith("t1", "instagram", "1", "tres", null, "m3", { burstWaitMs: 0 });
  });

  it("dos conversaciones: un run cada una", async () => {
    const poll = await setup([msg("a1", "1", nowIso(1)), msg("b1", "2", nowIso(2)), msg("a2", "1", nowIso(3))]);
    await poll("t1", CREDS);
    expect(vi.mocked(maybeRunBot).mock.calls.map((c) => [c[2], c[5]])).toEqual([["1", "a2"], ["2", "b1"]]);
  });

  it("duplicados: no corre el bot", async () => {
    const poll = await setup([msg("m1", "1", nowIso(1))], () => false);
    await poll("t1", CREDS);
    expect(maybeRunBot).not.toHaveBeenCalled();
  });

  it("un error del bot en una conversación no frena la otra", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const poll = await setup([msg("a1", "1", nowIso(1)), msg("b1", "2", nowIso(2))]);
    vi.mocked(maybeRunBot).mockRejectedValueOnce(new Error("boom"));
    await expect(poll("t1", CREDS)).resolves.toBe(2);
    expect(maybeRunBot).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it("pide 30 conversaciones y 10 mensajes, y loguea solo conteos (sin texto ni ids)", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const poll = await setup([msg("m1", "1", nowIso(1), "secreto"), { id: "m2", from: { id: "2" }, created_time: nowIso(2) } as ReturnType<typeof msg>]);
    await poll("t1", CREDS);
    const url = String(vi.mocked(fetch).mock.calls[0][0]);
    expect(url).toContain("limit=30");
    expect(decodeURIComponent(url)).toContain("messages.limit(10)");
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines).toContain("[instagram-sync] conversaciones: 1, mensajes: 2, entrantes en ventana: 2, nuevos: 2, sin texto: 1");
    // El adjunto sin archivo deja una línea con solo NOMBRES de campos para diagnosticar qué es.
    expect(lines.some((l) => l.startsWith("[instagram-sync] adjunto sin archivo: campos="))).toBe(true);
    expect(lines.join("\n")).not.toContain("secreto");
    log.mockRestore();
  });

  it("sin novedades no loguea", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const poll = await setup([]);
    await poll("t1", CREDS);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("abortada la señal no arranca runs del bot", async () => {
    const poll = await setup([msg("a1", "1", nowIso(1))]);
    const ac = new AbortController();
    ac.abort();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ data: [{ messages: { data: [msg("a1", "1", nowIso(1))] } }] }) })));
    await poll("t1", CREDS, Date.now(), ac.signal);
    expect(maybeRunBot).not.toHaveBeenCalled();
  });
});

describe("publicaciones compartidas e historias", () => {
  const base = { id: "m9", from: { id: "99" }, created_time: "2026-12-02T00:04:00+0000" };
  it("una publicación compartida llega como texto con su enlace", () => {
    const p = toWebhookPayload(SELF, { ...base, shares: { data: [{ link: "https://www.instagram.com/p/abc/" }] } });
    expect(p.entry[0].messaging[0].message).toEqual({ mid: "m9", text: "Compartió una publicación de Instagram: https://www.instagram.com/p/abc/" });
  });
  it("una mención de historia con archivo llega como imagen", () => {
    const p = toWebhookPayload(SELF, { ...base, story: { mention: { cdn_url: "https://cdn.example/s.jpg" } } });
    expect(p.entry[0].messaging[0].message).toEqual({ mid: "m9", attachments: [{ type: "image", payload: { url: "https://cdn.example/s.jpg" } }] });
  });
  it("mensaje no compatible: aviso en vez de «no se guardó el archivo»", () => {
    const p = toWebhookPayload(SELF, { ...base, is_unsupported: true });
    expect(p.entry[0].messaging[0].message).toMatchObject({ text: expect.stringContaining("abrilo en la app de Instagram") });
  });
});

describe("audios (notas de voz)", () => {
  const base = { id: "m8", from: { id: "99" }, created_time: "2026-12-02T00:04:00+0000" };
  it("audio_data o mime audio/* se guardan como audio con su archivo", () => {
    const a = toWebhookPayload(SELF, { ...base, attachments: { data: [{ audio_data: { url: "https://cdn.example/a.mp4" } }] } });
    expect(a.entry[0].messaging[0].message).toEqual({ mid: "m8", attachments: [{ type: "audio", payload: { url: "https://cdn.example/a.mp4" } }] });
    const b = toWebhookPayload(SELF, { ...base, attachments: { data: [{ file_url: "https://cdn.example/b.mp4", mime_type: "audio/mp4" }] } });
    expect(b.entry[0].messaging[0].message).toEqual({ mid: "m8", attachments: [{ type: "audio", payload: { url: "https://cdn.example/b.mp4" } }] });
  });
});
