import { describe, expect, test } from "vitest";
import { closedConversationPatch, nextAfterRemoval } from "./close-chat";
import { freshSession } from "@/lib/bot/state-machine";

describe("closedConversationPatch", () => {
  const now = "2026-12-01T12:00:00.000Z";

  test("devuelve la conversación al bot y la desasigna", () => {
    const p = closedConversationPatch(now);
    expect(p.handled_by).toBe("bot");
    expect(p.bot_active).toBe(true);
    expect(p.assigned_to).toBeNull();
    expect(p.bot_waiting_since).toBeNull();
    expect(p.bot_nudged_at).toBeNull();
  });

  test("bot_state es una sesión nueva cerrada (fin) con touchedAt, igual que el cron de inactividad", () => {
    const p = closedConversationPatch(now);
    expect(JSON.parse(p.bot_state)).toEqual({ ...freshSession(), state: "fin", touchedAt: now });
  });

  test("nunca deja bot_active=true con handled_by='human'", () => {
    const p = closedConversationPatch(now);
    expect(p.bot_active && (p.handled_by as string) === "human").toBe(false);
  });
});

describe("nextAfterRemoval", () => {
  test("elige el siguiente de la lista", () => {
    expect(nextAfterRemoval(["a", "b", "c"], "b")).toBe("c");
  });
  test("si era el último, elige el anterior", () => {
    expect(nextAfterRemoval(["a", "b", "c"], "c")).toBe("b");
  });
  test("si era el único, no queda nada seleccionado", () => {
    expect(nextAfterRemoval(["a"], "a")).toBeNull();
  });
  test("si no estaba en la lista, el primero (o nada)", () => {
    expect(nextAfterRemoval(["a", "b"], "z")).toBe("a");
    expect(nextAfterRemoval([], "z")).toBeNull();
  });
});
