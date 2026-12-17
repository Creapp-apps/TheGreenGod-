import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { describe, expect, test } from "vitest";
import { planDevolucion } from "./devolver";
import { COPY } from "./copy";
import { renderPlainText } from "./out-message";
import type { BotSession } from "./state-machine";
import type { BotStateId } from "./flow.types";

const NOW = new Date("2026-12-17T15:00:00.000Z");
const hace = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const sess = (state: BotStateId, over: Partial<BotSession> = {}): BotSession => ({ state, retries: 1, consent: true, answers: { flujo: "asociacion" }, touchedAt: hace(20), ...over });
const plan = (bot: BotSession | null, over: Partial<Parameters<typeof planDevolucion>[0]> = {}) =>
  planDevolucion({ bot, draft: null, channel: "whatsapp", lastInboundAt: hace(1), now: NOW, ...over });

describe("planDevolucion", () => {
  test("consentimiento con ventana abierta: habla primero («seguimos» + la pregunta)", () => {
    const p = plan(sess("consentimiento"));
    expect(p.habla).toBe(true);
    expect(p.session.state).toBe("consentimiento");
    expect(p.messages.length).toBe(2);
    expect(p.messages[0].body).toContain(COPY.asoc.retomando);
    expect(renderPlainText(p.messages[1])).toContain("datos");
    expect(p.descripcion).toContain("consentimiento");
  });
  test("handoff con pausedFrom a_dni y borrador sin dni: sigue con los datos que faltan", () => {
    const bot = sess("handoff", { pausedFrom: { state: "a_dni", retries: 0, consent: true, answers: { flujo: "asociacion" } } });
    const p = plan(bot, { draft: { nombre: "Ana", apellido: "Pérez", email: "a@b.com" } });
    expect(p.session.state).toBe("a_datos");
    expect(p.habla).toBe(true);
    expect(p.descripcion).toContain("datos que faltan");
  });
  test("handoff sin pausedFrom (chat viejo): menú en silencio", () => {
    const p = plan(sess("handoff"));
    expect(p.session.state).toBe("menu");
    expect(p.habla).toBe(false);
    expect(p.messages).toEqual([]);
    expect(p.descripcion).toContain("esperará");
  });
  test("pausedFrom ofrecer_humano: menú", () => {
    const bot = sess("handoff", { pausedFrom: { state: "ofrecer_humano", retries: 0, consent: false, answers: {} } });
    expect(plan(bot).session.state).toBe("menu");
  });
  test("estado menu: silencio y se conserva", () => {
    const p = plan(sess("menu", { consent: false, answers: {} }));
    expect(p.session.state).toBe("menu");
    expect(p.habla).toBe(false);
  });
  test("pregunta pendiente pero ventana vencida (30 h): no habla, conserva el paso", () => {
    const p = plan(sess("consentimiento"), { lastInboundAt: hace(30) });
    expect(p.habla).toBe(false);
    expect(p.messages).toEqual([]);
    expect(p.session.state).toBe("consentimiento");
  });
  test("sin last_inbound_at: no habla", () => {
    expect(plan(sess("consentimiento"), { lastInboundAt: null }).habla).toBe(false);
  });
  test("borrador completo y paso a_resumen: vuelve al resumen y lo muestra", () => {
    const draft = { nombre: "Ana", apellido: "Pérez", dni: "30123456", fecha_nacimiento: "1990-03-15", email: "a@b.com", codigo_vinculacion: "ABC123DEF4567", domicilio: "Calle 1", localidad: "Rosario", provincia: "Santa Fe", telefono: "5491100000000" };
    const p = plan(sess("a_resumen"), { draft });
    expect(p.session.state).toBe("a_resumen");
    expect(p.messages.map((m) => m.body).join("\n")).toContain("Revisá que tus datos estén bien");
  });
  test("renueva el reloj y limpia reintentos y candidata", () => {
    const p = plan(sess("consentimiento", { pending: { optionId: "x", label: "y", state: "consentimiento", at: hace(1) } }));
    expect(p.session.touchedAt).toBe(NOW.toISOString());
    expect(p.session.retries).toBe(0);
    expect(p.session.pending).toBeUndefined();
    expect(p.session.pausedFrom).toBeUndefined();
  });
  test("sin sesión (null): menú en silencio", () => {
    expect(plan(null).session.state).toBe("menu");
  });
});
