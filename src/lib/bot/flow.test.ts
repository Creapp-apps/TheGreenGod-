import { describe, expect, test } from "vitest";
import { BOT_FLOW, getNode } from "./flow";
import type { BotStateId } from "./flow.types";

function reachable(from: BotStateId, blocked?: BotStateId): Set<BotStateId> {
  const seen = new Set<BotStateId>();
  const stack: BotStateId[] = [from];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === blocked || seen.has(id)) continue;
    seen.add(id);
    for (const o of getNode(id).options ?? []) stack.push(o.next);
  }
  return seen;
}

describe("BOT_FLOW", () => {
  test("menu ofrece 2 opciones: asociarme y consultas", () => {
    const opts = getNode("menu").options!;
    expect(opts.map((o) => [o.label, o.next])).toEqual([
      ["🤝 Quiero asociarme", "consentimiento"],
      ["💬 Consultas", "handoff"],
    ]);
  });

  test("salud viene después de consentimiento", () => {
    const nexts = getNode("consentimiento").options!.map((o) => o.next);
    expect(nexts).toContain("salud");
    expect(reachable("salud").has("consentimiento")).toBe(false);
    // sin pasar por consentimiento, salud es inalcanzable
    expect(reachable("inicio", "consentimiento").has("salud")).toBe(false);
  });

  test("nodo salud es sensitive", () => {
    expect(getNode("salud").sensitive).toBe(true);
    expect(getNode("salud").collects).toBe("salud");
  });

  test("cada nodo coincide con su clave", () => {
    for (const [k, n] of Object.entries(BOT_FLOW)) expect(n.id).toBe(k);
  });
});
