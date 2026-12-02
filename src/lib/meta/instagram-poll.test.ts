import { describe, expect, it, vi } from "vitest";

vi.mock("./receive", () => ({ handleEvent: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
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
    expect(out.map((m) => m.id)).toEqual(["a", "b"]);
    expect(POLL_WINDOW_MS).toBe(600_000);
  });

  it("arma el mismo payload que el webhook", () => {
    const p = toWebhookPayload(SELF, msg("m1", "99", "2026-12-02T00:04:00+0000", "Hola"));
    const ev = p.entry[0].messaging[0];
    expect(p.object).toBe("instagram");
    expect(ev.sender.id).toBe("99");
    expect(ev.message).toEqual({ mid: "m1", text: "Hola" });
  });
});
