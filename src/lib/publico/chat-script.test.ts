import { describe, expect, test } from "vitest";
import { getNode, NODES, ROOT, typingDelay } from "./chat-script";

describe("chat-script", () => {
  test("los ids son únicos", () => {
    expect(new Set(NODES.map((n) => n.id)).size).toBe(NODES.length);
  });
  test("ROOT y next apuntan a nodos existentes", () => {
    for (const id of ROOT) expect(getNode(id), id).toBeDefined();
    for (const n of NODES) for (const id of n.next ?? []) expect(getNode(id), `${n.id}->${id}`).toBeDefined();
  });
  test("cada nodo tiene respuesta y no se ofrece a sí mismo", () => {
    for (const n of NODES) {
      expect(n.answer.length).toBeGreaterThan(0);
      expect(n.next ?? []).not.toContain(n.id);
    }
  });
  test("typingDelay está acotado", () => {
    expect(typingDelay("")).toBe(700);
    expect(typingDelay("x".repeat(5000))).toBe(1800);
  });
});
