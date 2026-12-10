import { describe, expect, it } from "vitest";
import { conversationToItem, type ConvRow } from "./items";
import { ago, semaforo } from "./semaforo";

const NOW = new Date("2026-12-10T12:00:00Z").getTime();
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

type Over = Partial<ConvRow> & { lead_status?: string; converted?: string | null; step?: string | null };
function item(o: Over = {}) {
  const { lead_status, converted, step, ...row } = o;
  const c = conversationToItem({
    id: "c1", channel: "whatsapp", external_id: "549", contact_name: "Ana", contact_handle: null,
    last_message_at: minAgo(5), last_message_preview: "hola", last_inbound_at: minAgo(5), unread: 0,
    bot_active: true, handled_by: "bot", assigned_to: null, lead_id: null,
    lead: lead_status || converted ? { status: lead_status ?? null, classification: null, converted_member_id: converted ?? null, channel_source: null } : null,
    ...row,
  });
  c.onboarding_step = step ?? null;
  return c;
}

describe("semaforo", () => {
  it("verde: ya es socio, o está en el tablero de Incorporación", () => {
    expect(semaforo(item({ converted: "M1" }), NOW)).toMatchObject({ color: "verde", reason: "Ya es socio/a" });
    expect(semaforo(item({ lead_status: "socio" }), NOW).color).toBe("verde");
    expect(semaforo(item({ step: "en_revision_medica", handled_by: "human", last_inbound_at: minAgo(300), last_message_at: minAgo(300) }), NOW))
      .toMatchObject({ color: "verde", reason: "En incorporaciones · En revisión médica" });
  });

  it("rojo: atiende una persona y la persona escribió último", () => {
    const s = semaforo(item({ handled_by: "human", bot_active: false, last_inbound_at: minAgo(180), last_message_at: minAgo(180) }), NOW);
    expect(s).toEqual({ color: "rojo", reason: "Esperando tu respuesta hace 3 h" });
  });

  it("rojo aunque pasen más de 24 h: seguimos debiéndole la respuesta (no se enfría)", () => {
    const s = semaforo(item({ handled_by: "human", bot_active: false, last_inbound_at: minAgo(60 * 30), last_message_at: minAgo(60 * 30) }), NOW);
    expect(s.color).toBe("rojo");
  });

  it("rojo: derivado al equipo y sin responsable", () => {
    expect(semaforo(item({ lead_status: "handoff", last_message_at: minAgo(1), last_inbound_at: minAgo(30) }), NOW))
      .toEqual({ color: "rojo", reason: "Derivado al equipo, sin responsable" });
  });

  it("rojo: el bot atiende pero la persona escribió hace más de 10 min y nadie contestó", () => {
    expect(semaforo(item({ last_inbound_at: minAgo(20), last_message_at: minAgo(20) }), NOW))
      .toEqual({ color: "rojo", reason: "Sin respuesta hace 20 min: el bot no contestó" });
  });

  it("amarillo: el bot atiende y el último mensaje es suyo (o es reciente)", () => {
    expect(semaforo(item({ last_inbound_at: minAgo(30), last_message_at: minAgo(29) }), NOW)).toEqual({ color: "amarillo", reason: "El bot está atendiendo" });
    expect(semaforo(item({ last_inbound_at: minAgo(3), last_message_at: minAgo(3) }), NOW).color).toBe("amarillo");
  });

  it("amarillo: respondimos nosotros y esperamos a la persona", () => {
    const s = semaforo(item({ handled_by: "human", bot_active: false, last_inbound_at: minAgo(120), last_message_at: minAgo(60) }), NOW);
    expect(s).toEqual({ color: "amarillo", reason: "Respondimos: esperando a la persona" });
  });

  it("gris: más de 24 h sin movimiento y sin nada pendiente nuestro", () => {
    const s = semaforo(item({ last_inbound_at: minAgo(60 * 30), last_message_at: minAgo(60 * 29) }), NOW);
    expect(s).toEqual({ color: "gris", reason: "Sin movimiento hace 29 h" });
    expect(semaforo(item({ handled_by: "human", bot_active: false, last_inbound_at: minAgo(60 * 30), last_message_at: minAgo(60 * 25) }), NOW).color).toBe("gris");
  });

  it("sin mensajes: amarillo del bot, no rompe", () => {
    expect(semaforo(item({ last_message_at: null, last_inbound_at: null }), NOW).color).toBe("amarillo");
  });
});

describe("ago", () => {
  it("minutos, horas y días", () => {
    expect(ago(30_000)).toBe("hace instantes");
    expect(ago(5 * 60_000)).toBe("hace 5 min");
    expect(ago(3 * 3600_000)).toBe("hace 3 h");
    expect(ago(72 * 3600_000)).toBe("hace 3 días");
  });
});
