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
  const base = { closed: true, botOn: false, assignedTo: "", sawBotOn: false };
  test("al instante tras cerrar (props aún sin refrescar, nadie asignado): visible", () => {
    expect(closedNoticeVisible(base)).toBe(true);
  });
  test("tras el refresh con el bot atendiendo: visible", () => {
    expect(closedNoticeVisible({ ...base, botOn: true, sawBotOn: true })).toBe(true);
  });
  test("tras el refresh y vuelto a humano: oculto", () => {
    expect(closedNoticeVisible({ ...base, botOn: false, sawBotOn: true })).toBe(false);
  });
  test("si lo asignan/toman: oculto", () => {
    expect(closedNoticeVisible({ ...base, assignedTo: "u1" })).toBe(false);
    expect(closedNoticeVisible({ ...base, botOn: true, sawBotOn: true, assignedTo: "u1" })).toBe(false);
  });
  test("sin cierre, nunca", () => {
    expect(closedNoticeVisible({ ...base, closed: false })).toBe(false);
    expect(closedNoticeVisible({ ...base, closed: false, botOn: true, sawBotOn: true })).toBe(false);
  });
});
