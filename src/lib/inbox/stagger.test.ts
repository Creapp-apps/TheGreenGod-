import { describe, expect, test } from "vitest";
import {
  LIST_STAGGER_CAP,
  MESSAGE_STAGGER_CAP,
  listKey,
  listStaggerIndex,
  messageStagger,
} from "./stagger";

describe("listStaggerIndex", () => {
  test("escalona los primeros y topea el resto", () => {
    expect(listStaggerIndex(0)).toBe(0);
    expect(listStaggerIndex(5)).toBe(5);
    expect(listStaggerIndex(LIST_STAGGER_CAP - 1)).toBe(LIST_STAGGER_CAP - 1);
    expect(listStaggerIndex(LIST_STAGGER_CAP + 40)).toBe(LIST_STAGGER_CAP - 1);
  });
});

describe("messageStagger", () => {
  test("historial corto: todos escalonados en orden", () => {
    expect([0, 1, 2].map((i) => messageStagger(i, 3))).toEqual([0, 1, 2]);
  });

  test("historial largo: solo los últimos (los visibles) escalonan; los viejos no animan", () => {
    const n = 50;
    expect(messageStagger(0, n)).toBeNull();
    expect(messageStagger(n - MESSAGE_STAGGER_CAP - 1, n)).toBeNull();
    expect(messageStagger(n - MESSAGE_STAGGER_CAP, n)).toBe(0);
    expect(messageStagger(n - 1, n)).toBe(MESSAGE_STAGGER_CAP - 1);
  });

  test("mensaje nuevo (llegado después de la carga) entra solo, sin demora", () => {
    expect(messageStagger(50, 50)).toBe(0);
    expect(messageStagger(51, 50)).toBe(0);
  });

  test("el valor de un mensaje ya renderizado no cambia cuando llega otro (no re-anima)", () => {
    const before = [...Array(12).keys()].map((i) => messageStagger(i, 12));
    const after = [...Array(13).keys()].map((i) => messageStagger(i, 12)).slice(0, 12);
    expect(after).toEqual(before);
  });
});

describe("listKey", () => {
  test("cambia solo con pestaña o toggles (no con un refresh de datos)", () => {
    const a = listKey("todos", false, false);
    expect(listKey("todos", false, false)).toBe(a);
    expect(listKey("whatsapp", false, false)).not.toBe(a);
    expect(listKey("todos", true, false)).not.toBe(a);
    expect(listKey("todos", false, true)).not.toBe(a);
    expect(listKey("todos", true, false)).not.toBe(listKey("todos", false, true));
  });
});
