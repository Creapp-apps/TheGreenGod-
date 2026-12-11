import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { parseSubs } from "./store";

describe("parseSubs", () => {
  const ok = { userId: "u1", endpoint: "https://push.example/abc", p256dh: "k", auth: "a", prefs: { turno: true } };
  it("acepta entradas válidas y descarta las rotas o con endpoint no https", () => {
    const out = parseSubs({ items: [ok, { ...ok, endpoint: "http://x" }, { ...ok, auth: "" }, null, "x"] });
    expect(out).toHaveLength(1);
    expect(out[0].prefs.turno).toBe(true);
    expect(out[0].prefs.mensaje).toBe(false);
  });
  it("sin forma esperada: lista vacía", () => {
    expect(parseSubs(null)).toEqual([]);
    expect(parseSubs({ items: "x" })).toEqual([]);
  });
});
