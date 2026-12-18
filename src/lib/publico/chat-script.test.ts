import { describe, expect, test } from "vitest";
import { GREETING, getNode, NODES, ROOT, typingDelay } from "./chat-script";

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

describe("marco legal en el chat", () => {
  test("el saludo recuerda el uso exclusivamente medicinal y el programa REPROCANN", () => {
    const g = GREETING.join(" ");
    expect(g).toMatch(/uso exclusivamente medicinal/);
    expect(g).toMatch(/programa REPROCANN/);
  });
  test("«¿Puedo comprar sin asociarme?» aclara que es solo uso medicinal, nunca recreativo, y que el aporte no es una venta", () => {
    const n = NODES.find((x) => x.id === "comprar")!;
    const a = Array.isArray(n.answer) ? n.answer.join(" ") : String(n.answer);
    expect(a).toMatch(/exclusivamente medicinal/);
    expect(a).toMatch(/no es una venta|sin fines de lucro/);
  });
});
