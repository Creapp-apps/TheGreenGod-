import { describe, expect, test } from "vitest";
import { closedConversationPatch, closedNoticeVisible } from "./close-chat";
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

describe("closedNoticeVisible", () => {
  test("se ve tras cerrar mientras el bot atiende y nadie lo tomó", () => {
    expect(closedNoticeVisible({ closed: true, botOn: true, assignedTo: "" })).toBe(true);
  });
  test("desaparece si lo vuelven a tomar o cambia el estado", () => {
    expect(closedNoticeVisible({ closed: true, botOn: false, assignedTo: "" })).toBe(false);
    expect(closedNoticeVisible({ closed: true, botOn: true, assignedTo: "u1" })).toBe(false);
  });
  test("sin cierre, nunca", () => {
    expect(closedNoticeVisible({ closed: false, botOn: true, assignedTo: "" })).toBe(false);
  });
});
