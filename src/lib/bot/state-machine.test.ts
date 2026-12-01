import { describe, expect, test } from "vitest";
import { advance, MAX_RETRIES, type BotSession } from "./state-machine";
import type { BotStateId } from "./flow.types";

const s = (state: BotStateId, over: Partial<BotSession> = {}): BotSession => ({
  state,
  retries: 0,
  consent: false,
  answers: {},
  ...over,
});

describe("advance", () => {
  test("menu opción 1 -> consentimiento, status calificando", () => {
    const o = advance(s("menu"), { kind: "option", optionId: "asociarme" });
    expect(o.session.state).toBe("consentimiento");
    expect(o.leadUpdate?.status).toBe("calificando");
    expect(o.reply).toContain("Ley 25.326");
  });

  test("intent humano en cualquier estado -> handoff", () => {
    for (const st of ["inicio", "menu", "salud", "provincia"] as BotStateId[]) {
      const o = advance(s(st), { kind: "intent", intent: "humano" });
      expect(o.handoff).toBe(true);
      expect(o.reply).toBeTruthy();
    }
  });

  test("no_entendido incrementa retries y al llegar a MAX_RETRIES hace handoff", () => {
    expect(MAX_RETRIES).toBe(2);
    const o1 = advance(s("menu"), { kind: "intent", intent: "no_entendido" });
    expect(o1.session.retries).toBe(1);
    expect(o1.handoff).toBeFalsy();
    const o2 = advance(o1.session, { kind: "text", text: "asdf" });
    expect(o2.session.retries).toBe(2);
    expect(o2.handoff).toBe(true);
  });

  test("salud sin consentimiento -> needsConsent y sin storeSensitive", () => {
    const o = advance(s("salud", { consent: false }), { kind: "text", text: "epilepsia" });
    expect(o.needsConsent).toBe(true);
    expect(o.storeSensitive).toBeUndefined();
  });

  test("salud con consentimiento -> storeSensitive", () => {
    const o = advance(s("salud", { consent: true }), { kind: "text", text: "epilepsia" });
    expect(o.storeSensitive).toEqual({ kind: "salud", value: "epilepsia" });
    expect(o.session.state).toBe("primera_o_renovacion");
    const o2 = advance(s("salud", { consent: true }), { kind: "option", optionId: "si" });
    expect(o2.storeSensitive).toEqual({ kind: "salud", value: "Sí" });
  });

  test("consentimiento acepto/no acepto", () => {
    const a = advance(s("consentimiento"), { kind: "option", optionId: "acepto" });
    expect(a.session.consent).toBe(true);
    expect(a.session.state).toBe("salud");
    const n = advance(s("consentimiento"), { kind: "option", optionId: "no_acepto" });
    expect(n.session.state).toBe("fin");
    expect(n.session.consent).toBe(false);
  });

  test("clasificacion calificado -> status calificado + handoff", () => {
    const o = advance(s("clasificacion"), { kind: "option", optionId: "calificado" });
    expect(o.leadUpdate?.status).toBe("calificado");
    expect(o.leadUpdate?.classification).toBe("calificado");
    expect(o.handoff).toBe(true);
  });

  test("falta requisito -> classification falta_requisito, seguimiento", () => {
    const o = advance(s("clasificacion"), { kind: "option", optionId: "falta_requisito" });
    expect(o.leadUpdate?.classification).toBe("falta_requisito");
    expect(o.session.state).toBe("seguimiento");
  });

  test("provincia texto libre se guarda y avanza", () => {
    const o = advance(s("provincia"), { kind: "text", text: "Mendoza" });
    expect(o.session.answers.provincia).toBe("Mendoza");
    expect(o.session.state).toBe("clasificacion");
  });

  test("salud sin consent: no guarda texto, vuelve a consentimiento con su prompt", () => {
    const o = advance(s("salud"), { kind: "text", text: "epilepsia" });
    expect(Object.values(o.session.answers)).not.toContain("epilepsia");
    expect(o.session.state).toBe("consentimiento");
    expect(o.reply).toContain("Ley 25.326");
    const n = advance(s("salud"), { kind: "intent", intent: "no_entendido" });
    expect(n.needsConsent).toBe(true);
    expect(n.session.state).toBe("consentimiento");
    expect(n.reply).not.toContain("diagnóstico");
  });

  test("no muta la sesión de entrada", () => {
    const input = Object.freeze({ ...s("provincia"), answers: Object.freeze({ a: "b" }) }) as BotSession;
    const snap = JSON.stringify(input);
    advance(input, { kind: "text", text: "Salta" });
    advance(input, { kind: "intent", intent: "no_entendido" });
    advance(s("fin"), { kind: "text", text: "x" });
    expect(JSON.stringify(input)).toBe(snap);
  });

  test("estados terminales: no_entendido es no-op, humano idempotente en handoff", () => {
    for (const st of ["handoff", "seguimiento", "fin"] as BotStateId[]) {
      const sess = s(st, { retries: 1 });
      const o = advance(sess, { kind: "intent", intent: "no_entendido" });
      expect(o).toEqual({ session: sess, reply: null });
      expect(o.session).not.toBe(sess);
    }
    const h = advance(s("handoff"), { kind: "intent", intent: "humano" });
    expect(h.handoff).toBeUndefined();
    expect(h.leadUpdate).toBeUndefined();
    expect(h.reply).toBeNull();
    expect(advance(s("seguimiento"), { kind: "intent", intent: "humano" }).handoff).toBe(true);
  });

  test("falta_requisito -> status en_seguimiento", () => {
    const o = advance(s("clasificacion"), { kind: "option", optionId: "falta_requisito" });
    expect(o.leadUpdate?.status).toBe("en_seguimiento");
  });

  test("menu otra_consulta: handoff sin status calificando", () => {
    const o = advance(s("menu"), { kind: "option", optionId: "otra_consulta" });
    expect(o.handoff).toBe(true);
    expect(o.leadUpdate?.status).toBe("handoff");
  });
});
